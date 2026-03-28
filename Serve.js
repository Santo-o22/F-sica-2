const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const http = require('http');
const socketIo = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: "*" } });

// Configuração
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const JWT_SECRET = 'your-secret-key-change-this';
const MONGODB_URI = 'mongodb://localhost:27017/physics-edu';

// Conexão com MongoDB
mongoose.connect(MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});

// ======================== SCHEMAS ========================

// Schema de Usuário
const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  email: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  role: { 
    type: String, 
    enum: ['user', 'professor', 'diretora', 'auxiliar', 'gerente', 'dono', 'scripter'],
    default: 'user' 
  },
  createdAt: { type: Date, default: Date.now },
  mutedUntil: { type: Date, default: null },
  lastLogin: { type: Date },
  lastLogout: { type: Date },
});

// Schema de Mensagens do Chat
const chatSchema = new mongoose.Schema({
  username: String,
  message: String,
  role: String,
  timestamp: { type: Date, default: Date.now },
  isPublic: { type: Boolean, default: true },
  deleted: { type: Boolean, default: false },
});

// Schema de Feedback
const feedbackSchema = new mongoose.Schema({
  username: String,
  message: String,
  censoredContent: String,
  timestamp: { type: Date, default: Date.now },
});

// Schema de Logs
const logSchema = new mongoose.Schema({
  username: String,
  action: String,
  timestamp: { type: Date, default: Date.now },
  details: mongoose.Schema.Types.Mixed,
});

// Schema de Atividades
const activitySchema = new mongoose.Schema({
  title: String,
  description: String,
  type: String,
  createdBy: String,
  createdAt: { type: Date, default: Date.now },
  imageUrl: String,
});

// Schema de Vídeos
const videoSchema = new mongoose.Schema({
  title: String,
  embedUrl: String,
  type: { type: String, enum: ['MU', 'MUV'] },
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

const User = mongoose.model('User', userSchema);
const Chat = mongoose.model('Chat', chatSchema);
const Feedback = mongoose.model('Feedback', feedbackSchema);
const Log = mongoose.model('Log', logSchema);
const Activity = mongoose.model('Activity', activitySchema);
const Video = mongoose.model('Video', videoSchema);

// ======================== PALAVRAS CENSURADAS ========================

const bannedWords = [
  'palavrão1', 'palavrão2', 'spam', 'pornô', 'droga', 
  'assassino', 'estupro', 'suicidio'
];

function censorMessage(message) {
  let censored = message;
  bannedWords.forEach(word => {
    const regex = new RegExp(word, 'gi');
    censored = censored.replace(regex, '*'.repeat(word.length));
  });
  return censored;
}

function hasBannedWords(message) {
  return bannedWords.some(word => 
    new RegExp(word, 'i').test(message)
  );
}

// ======================== AUTENTICAÇÃO ========================

// Registrar Usuário
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validar nick apropriado
    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
      return res.status(400).json({ error: 'Nick contém caracteres inválidos' });
    }

    // Validar tamanho do nick
    if (username.length < 3 || username.length > 20) {
      return res.status(400).json({ error: 'Nick deve ter entre 3 e 20 caracteres' });
    }

    const existingUser = await User.findOne({ 
      $or: [{ email }, { username }] 
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Usuário ou email já existe' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({ 
      username, 
      email, 
      password: hashedPassword,
      role: 'user'
    });

    await user.save();

    // Log de criação de conta
    await Log.create({
      username,
      action: 'ACCOUNT_CREATED',
      details: { email }
    });

    const token = jwt.sign({ userId: user._id, username, role: user.role }, JWT_SECRET);

    res.json({ token, user: { id: user._id, username, role: user.role } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });

    if (!user) {
      return res.status(400).json({ error: 'Usuário não encontrado' });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      return res.status(400).json({ error: 'Senha incorreta' });
    }

    // Atualizar último login
    user.lastLogin = new Date();
    await user.save();

    // Log de login
    await Log.create({
      username: user.username,
      action: 'LOGIN',
      details: { ip: req.ip }
    });

    const token = jwt.sign({ userId: user._id, username: user.username, role: user.role }, JWT_SECRET);

    res.json({ token, user: { id: user._id, username: user.username, role: user.role } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Middleware de Autenticação
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Token não fornecido' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Token inválido' });
    req.user = user;
    next();
  });
}

// ======================== CHAT ========================

io.on('connection', (socket) => {
  console.log('Usuário conectado:', socket.id);

  socket.on('send-message', async (data) => {
    try {
      const user = await User.findOne({ username: data.username });

      // Verificar se o usuário está mutado
      if (user && user.mutedUntil && user.mutedUntil > new Date()) {
        socket.emit('muted-notification', {
          message: 'Você está mutado temporariamente!'
        });
        return;
      }

      // Verificar palavras banidas
      if (hasBannedWords(data.message)) {
        socket.emit('warning-message', {
          title: '⚠️ AVISO DO ROBÔ',
          message: `Detectamos palavras inadequadas em sua mensagem. Os administradores estão vendo tudo! Comportamento inadequado resultará em mutação.`
        });

        // Notificar admins
        io.emit('admin-notification', {
          type: 'BANNED_WORDS_DETECTED',
          user: data.username,
          message: data.message,
          timestamp: new Date()
        });

        // Salvar feedback de censura
        await Feedback.create({
          username: data.username,
          message: data.message,
          censoredContent: censorMessage(data.message)
        });

        return;
      }

      // Salvar mensagem
      const chat = new Chat({
        username: data.username,
        message: data.message,
        role: data.role,
        isPublic: data.isPublic
      });

      await chat.save();

      // Emitir para todos
      io.emit('receive-message', {
        id: chat._id,
        username: data.username,
        message: data.message,
        role: data.role,
        timestamp: chat.timestamp
      });
    } catch (error) {
      console.error('Erro ao salvar mensagem:', error);
    }
  });

  socket.on('disconnect', () => {
    console.log('Usuário desconectado:', socket.id);
  });
});

// ======================== PAINEL ADMIN ========================

// Mutar usuário
app.post('/api/admin/mute', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'gerente', 'auxiliar', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const { username, minutes } = req.body;
    const user = await User.findOne({ username });

    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    user.mutedUntil = new Date(Date.now() + minutes * 60000);
    await user.save();

    await Log.create({
      username: req.user.username,
      action: 'USER_MUTED',
      details: { targetUser: username, minutes }
    });

    io.emit('user-muted', { username, minutes });

    res.json({ success: true, message: `${username} foi mutado por ${minutes} minutos` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Desmutar usuário
app.post('/api/admin/unmute', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'gerente', 'auxiliar', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const { username } = req.body;
    const user = await User.findOne({ username });

    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    user.mutedUntil = null;
    await user.save();

    await Log.create({
      username: req.user.username,
      action: 'USER_UNMUTED',
      details: { targetUser: username }
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Apagar mensagem do chat
app.delete('/api/admin/chat/:id', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'gerente', 'auxiliar', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    await Chat.findByIdAndUpdate(req.params.id, { deleted: true });

    await Log.create({
      username: req.user.username,
      action: 'MESSAGE_DELETED',
      details: { messageId: req.params.id }
    });

    io.emit('message-deleted', { messageId: req.params.id });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Dar cargo ao usuário (apenas scripter fundador)
app.post('/api/admin/assign-role', authenticateToken, async (req, res) => {
  try {
    if (req.user.username !== 'luis' || req.user.password !== 'hashed_password') {
      return res.status(403).json({ error: 'Apenas o scripter fundador pode fazer isso' });
    }

    const { username, role } = req.body;
    const user = await User.findOne({ username });

    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    user.role = role;
    await user.save();

    await Log.create({
      username: req.user.username,
      action: 'ROLE_ASSIGNED',
      details: { targetUser: username, newRole: role }
    });

    res.json({ success: true, message: `${username} agora é ${role}` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Ver logs (apenas dono para cima)
app.get('/api/admin/logs', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const logs = await Log.find().sort({ timestamp: -1 }).limit(100);
    res.json(logs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ======================== ATIVIDADES ========================

// Criar atividade
app.post('/api/activities', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'scripter', 'professor'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const { title, description, type, imageUrl } = req.body;

    const activity = new Activity({
      title,
      description,
      type,
      createdBy: req.user.username,
      imageUrl
    });

    await activity.save();
    res.json(activity);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Apagar atividade (apenas scripter)
app.delete('/api/activities/:id', authenticateToken, async (req, res) => {
  try {
    if (req.user.username !== 'luis') {
      return res.status(403).json({ error: 'Apenas o scripter pode apagar atividades' });
    }

    await Activity.findByIdAndDelete(req.params.id);

    await Log.create({
      username: req.user.username,
      action: 'ACTIVITY_DELETED',
      details: { activityId: req.params.id }
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Listar atividades
app.get('/api/activities', async (req, res) => {
  try {
    const activities = await Activity.find();
    res.json(activities);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ======================== VÍDEOS ========================

// Adicionar vídeo (apenas dono para cima)
app.post('/api/videos', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const { title, embedUrl, type } = req.body;

    const video = new Video({ title, embedUrl, type });
    await video.save();

    res.json(video);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Atualizar link do vídeo (apenas dono para cima)
app.put('/api/videos/:id', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const { embedUrl, active } = req.body;
    const video = await Video.findByIdAndUpdate(req.params.id, { embedUrl, active }, { new: true });

    await Log.create({
      username: req.user.username,
      action: 'VIDEO_UPDATED',
      details: { videoId: req.params.id }
    });

    res.json(video);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Listar vídeos
app.get('/api/videos', async (req, res) => {
  try {
    const videos = await Video.find({ active: true });
    res.json(videos);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ======================== FEEDBACK ========================

// Criar feedback
app.post('/api/feedback', authenticateToken, async (req, res) => {
  try {
    const { message } = req.body;

    const feedback = new Feedback({
      username: req.user.username,
      message,
      censoredContent: censorMessage(message)
    });

    await feedback.save();
    res.json(feedback);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Apagar feedback (apenas admin)
app.delete('/api/feedback/:id', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'gerente', 'auxiliar', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    await Feedback.findByIdAndDelete(req.params.id);

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Listar feedback (apenas admin)
app.get('/api/feedback', authenticateToken, async (req, res) => {
  try {
    if (!['dono', 'gerente', 'auxiliar', 'scripter'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const feedback = await Feedback.find().sort({ timestamp: -1 });
    res.json(feedback);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ======================== USUÁRIO ========================

// Ver senha do usuário (apenas scripter fundador)
app.get('/api/users/:username/password', authenticateToken, async (req, res) => {
  try {
    if (req.user.username !== 'luis') {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    res.json({ password: user.password });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Excluir conta (apenas scripter fundador)
app.delete('/api/users/:username', authenticateToken, async (req, res) => {
  try {
    if (req.user.username !== 'luis') {
      return res.status(403).json({ error: 'Sem permissão' });
    }

    await User.findOneAndDelete({ username: req.params.username });

    await Log.create({
      username: req.user.username,
      action: 'ACCOUNT_DELETED',
      details: { targetUser: req.params.username }
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ======================== SERVIDOR ========================

const PORT = 5000;
server.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
