// ======================== CONFIGURAÇÃO ========================

const API_BASE = 'http://localhost:5000/api';
const socket = io();

let currentUser = null;
let currentPage = 'home';
let currentSlide = 0;
let simulationRunning = false;
let animationId = null;

// Estados da simulação
let simulationState = {
    position: 0,
    velocity: 0,
    acceleration: 0,
    time: 0,
    type: 'mu'
};

// ======================== AUTENTICAÇÃO ========================

async function login() {
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;

    try {
        const res = await fetch(`${API_BASE}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        const data = await res.json();

        if (!res.ok) throw new Error(data.error);

        localStorage.setItem('token', data.token);
        currentUser = data.user;
        updateUserUI();
        showNotification('Login realizado com sucesso!', 'success');
        navigateTo('home');
    } catch (error) {
        showNotification(error.message, 'error');
    }
}

async function register() {
    const username = document.getElementById('registerUsername').value;
    const email = document.getElementById('registerEmail').value;
    const password = document.getElementById('registerPassword').value;

    // Validação de nick
    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
        showNotification('Nick contém caracteres inválidos', 'error');
        return;
    }

    if (username.length < 3 || username.length > 20) {
        showNotification('Nick deve ter entre 3 e 20 caracteres', 'error');
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });

        const data = await res.json();

        if (!res.ok) throw new Error(data.error);

        localStorage.setItem('token', data.token);
        currentUser = data.user;
        updateUserUI();
        showNotification('Conta criada com sucesso!', 'success');
        navigateTo('home');
    } catch (error) {
        showNotification(error.message, 'error');
    }
}

function logout() {
    localStorage.removeItem('token');
    currentUser = null;
    updateUserUI();
    navigateTo('home');
    showNotification('Você saiu da conta', 'success');
}

function updateUserUI() {
    const userInfo = document.getElementById('userInfo');
    const loginBtn = document.getElementById('loginBtn');
    const adminLink = document.getElementById('adminLink');

    if (currentUser) {
        userInfo.style.display = 'flex';
        loginBtn.style.display = 'none';
        document.getElementById('username').textContent = currentUser.username;

        if (['dono', 'scripter', 'gerente', 'auxiliar', 'diretora'].includes(currentUser.role)) {
            adminLink.style.display = 'block';
        }
    } else {
        userInfo.style.display = 'none';
        loginBtn.style.display = 'block';
        adminLink.style.display = 'none';
    }
}

// ======================== NAVEGAÇÃO ========================

function navigateTo(page) {
    // Ocultar todas as páginas
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));

    // Mostrar página solicitada
    document.getElementById(`${page}Page`).classList.add('active');
    currentPage = page;

    // Carregar dados específicos da página
    if (page === 'theory') {
        drawGraphs();
        generateExercise();
    } else if (page === 'slides') {
        currentSlide = 0;
        updateSlide();
    } else if (page === 'admin') {
        loadAdminData();
    } else if (page === 'projects') {
        loadProjects();
    } else if (page === 'chat') {
        loadChatMessages();
    }
}

// ======================== SIMULAÇÃO ========================

function updateSimulation() {
    simulationState.type = document.getElementById('movementType').value;
    simulationState.velocity = parseFloat(document.getElementById('initialVelocity').value);
    simulationState.acceleration = parseFloat(document.getElementById('acceleration').value);

    document.getElementById('velocityDisplay').textContent = simulationState.velocity + ' m/s';
    document.getElementById('accelerationDisplay').textContent = simulationState.acceleration + ' m/s²';

    drawSimulation();
}

function startSimulation() {
    simulationRunning = true;
    simulationState.time = 0;
    simulationState.position = 0;

    function animate() {
        simulationState.time += 0.016; // ~60 FPS

        if (simulationState.type === 'mu') {
            // MU: s = s₀ + vt
            simulationState.position = simulationState.velocity * simulationState.time;
        } else {
            // MUV: s = s₀ + v₀t + ½at²
            simulationState.position = simulationState.velocity * simulationState.time + 
                                     0.5 * simulationState.acceleration * Math.pow(simulationState.time, 2);
            // v = v₀ + at
            simulationState.velocity = parseFloat(document.getElementById('initialVelocity').value) + 
                                      simulationState.acceleration * simulationState.time;
        }

        updateSimulationDisplay();
        drawSimulation();

        if (simulationRunning && simulationState.time < 10) {
            animationId = requestAnimationFrame(animate);
        } else {
            simulationRunning = false;
        }
    }

    animate();
}

function pauseSimulation() {
    simulationRunning = false;
    if (animationId) cancelAnimationFrame(animationId);
}

function resetSimulation() {
    pauseSimulation();
    simulationState.position = 0;
    simulationState.velocity = parseFloat(document.getElementById('initialVelocity').value);
    simulationState.time = 0;
    updateSimulationDisplay();
    drawSimulation();
}

function updateSimulationDisplay() {
    document.getElementById('positionInfo').textContent = simulationState.position.toFixed(2);
    document.getElementById('velocityInfo').textContent = simulationState.velocity.toFixed(2);
    document.getElementById('timeInfo').textContent = simulationState.time.toFixed(2);
    document.getElementById('accelerationInfo').textContent = simulationState.acceleration.toFixed(2);
}

function drawSimulation() {
    const canvas = document.getElementById('simulationCanvas');
    const ctx = canvas.getContext('2d');

    // Limpar canvas
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Desenhar rampas
    drawRamp(ctx, canvas);

    // Desenhar carrinho
    drawCart(ctx, canvas);

    // Desenhar informações
    ctx.fillStyle = '#000';
    ctx.font = '14px Arial';
    ctx.fillText(`Tempo: ${simulationState.time.toFixed(2)}s`, 10, 20);
    ctx.fillText(`Posição: ${simulationState.position.toFixed(2)}m`, 10, 40);
    ctx.fillText(`Velocidade: ${simulationState.velocity.toFixed(2)}m/s`, 10, 60);
}

function drawRamp(ctx, canvas) {
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ddd';

    if (simulationState.type === 'mu') {
        // Rampa reta (MU)
        ctx.beginPath();
        ctx.moveTo(50, 350);
        ctx.lineTo(750, 250);
        ctx.stroke();

        ctx.fillStyle = '#90EE90';
        ctx.font = 'bold 16px Arial';
        ctx.fillText('RAMPA RETA - MU (Velocidade Constante)', 100, 100);
    } else {
        // Rampa ondulada (MUV)
        ctx.fillStyle = '#FFB6C6';
        ctx.font = 'bold 16px Arial';
        ctx.fillText('RAMPA ONDULADA - MUV (Acelerada/Retardada)', 80, 100);

        // Desenhar onda
        ctx.beginPath();
        ctx.moveTo(50, 300);
        for (let i = 50; i < 750; i += 20) {
            ctx.quadraticCurveTo(i + 10, 280, i + 20, 300);
        }
        ctx.stroke();
    }
}

function drawCart(ctx, canvas) {
    // Calcular posição do carrinho
    const maxDistance = 700;
    const x = 50 + (simulationState.position / 100) * maxDistance;
    const y = simulationState.type === 'mu' ? 350 - (x - 50) * 0.143 : 300;

    // Carrinho (quadrado com rodas)
    ctx.fillStyle = '#FF6B6B';
    ctx.fillRect(x - 20, y - 15, 40, 30);

    // Rodas
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(x - 12, y + 15, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x + 12, y + 15, 6, 0, Math.PI * 2);
    ctx.fill();

    // Número do carrinho
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('🚗', x, y - 5);
}

// ======================== TEORIA E GRÁFICOS ========================

function drawGraphs() {
    drawMUGraphs();
    drawMUVGraphs();
}

function drawMUGraphs() {
    const canvas = document.getElementById('muGraphs');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Título
    ctx.fillStyle = '#000';
    ctx.font = 'bold 16px Arial';
    ctx.fillText('Gráficos do Movimento Uniforme', 10, 25);

    // Gráfico v x t (reta horizontal)
    ctx.strokeStyle = '#0066cc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(50, 100);
    ctx.lineTo(250, 100);
    ctx.stroke();

    ctx.fillText('v (m/s)', 30, 95);
    ctx.fillText('t (s)', 260, 110);

    // Gráfico s x t (reta inclinada)
    ctx.strokeStyle = '#ff6600';
    ctx.beginPath();
    ctx.moveTo(350, 150);
    ctx.lineTo(550, 50);
    ctx.stroke();

    ctx.fillText('s (m)', 330, 95);
    ctx.fillText('t (s)', 560, 160);
}

function drawMUVGraphs() {
    const canvas = document.getElementById('muvGraphs');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Título
    ctx.fillStyle = '#000';
    ctx.font = 'bold 16px Arial';
    ctx.fillText('Gráficos do Movimento Uniformemente Variado', 10, 25);

    // Gráfico v x t (reta inclinada)
    ctx.strokeStyle = '#00cc00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(50, 150);
    ctx.lineTo(250, 50);
    ctx.stroke();

    ctx.fillText('v (m/s)', 30, 145);
    ctx.fillText('t (s)', 260, 160);

    // Gráfico s x t (parábola)
    ctx.strokeStyle = '#cc0000';
    ctx.beginPath();
    for (let x = 0; x <= 200; x += 5) {
        const y = 150 - (x * x) / 200;
        if (x === 0) ctx.moveTo(350 + x, y);
        else ctx.lineTo(350 + x, y);
    }
    ctx.stroke();

    ctx.fillText('s (m)', 330, 145);
    ctx.fillText('t (s)', 560, 160);
}

// ======================== EXERCÍCIO ALEATÓRIO ========================

function generateExercise() {
    const exercises = [
        {
            question: 'Um carro se move com velocidade constante de 80 km/h. Qual a distância em 2,5 horas?',
            answer: '200'
        },
        {
            question: 'Um objeto em queda livre leva 3s para cair. Qual sua velocidade final? (g=10m/s²)',
            answer: '30'
        },
        {
            question: 'Um carro acelera de 0 a 100 km/h em 10s. Qual a aceleração?',
            answer: '10'
        },
        {
            question: 'Se um carro viaja a 60 km/h, quanto tempo leva para percorrer 180 km?',
            answer: '3'
        }
    ];

    const exercise = exercises[Math.floor(Math.random() * exercises.length)];
    document.getElementById('exerciseText').textContent = exercise.question;
    document.getElementById('exerciseText').dataset.answer = exercise.answer;
}

function checkExercise() {
    const answer = document.getElementById('exerciseAnswer').value;
    const correctAnswer = document.getElementById('exerciseText').dataset.answer;
    const feedback = document.getElementById('exerciseFeedback');

    if (answer === correctAnswer) {
        feedback.textContent = '✓ Correto!';
        feedback.style.color = 'green';
    } else {
        feedback.textContent = `✗ Incorreto. A resposta correta é ${correctAnswer}`;
        feedback.style.color = 'red';
    }
}

// ======================== SLIDES ========================

function nextSlide() {
    const slides = document.querySelectorAll('.slide');
    if (currentSlide < slides.length - 1) {
        currentSlide++;
        updateSlide();
    }
}

function previousSlide() {
    if (currentSlide > 0) {
        currentSlide--;
        updateSlide();
    }
}

function updateSlide() {
    const slides = document.querySelectorAll('.slide');
    slides.forEach((slide, index) => {
        slide.classList.remove('active');
        if (index === currentSlide) slide.classList.add('active');
    });

    document.getElementById('slideCounter').textContent = `${currentSlide + 1} / ${slides.length}`;

    // Desenhar gráficos se necessário
    if (currentSlide === 2) drawSlideGraphMU();
}

function drawSlideGraphMU() {
    const canvas = document.getElementById('slideGraphMU');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 500)
