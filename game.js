// Port de SH_v1.py (pygame) para JavaScript + Canvas.
//
// stratagem-game/
// ├── index.html
// ├── style.css
// ├── game.js
// ├── dados/
// │   └── stratagems.json              (planilha convertida, 1 objeto por linha)
// └── assets/
//     ├── imagens/
//     │   ├── setas/                   Stratagem_Arrow_{Up,Left,Down,Right}.svg
//     │   └── icones/                  <arquivo_imagem do JSON>, ex.: Airburst_Rocket_Launcher_Stratagem_Icon_Background.svg
//     └── sons/                        stratagem_input_<n>.wav

const LARGURA = 800;
const ALTURA = 600;
const L_SETA = 35;
const L_ICONE = 80;
const COR_FUNDO = 'rgb(30, 30, 30)';

const CAMINHO_DADOS = 'dados/stratagems.json';
const PASTA_SETAS = 'assets/imagens/setas';
const PASTA_ICONES = 'assets/imagens/icones';
const PASTA_SONS = 'assets/sons';

const EXT_IMAGEM = '.svg';
const EXT_SOM = '.wav';

const canvas = document.getElementById('janela');
const ctx = canvas.getContext('2d');

// Preenchido por carregarDados(). Cada item tem as colunas da planilha:
// { arquivo_imagem, nome_stratagem, combinacao_setas }
let ESTRATAGEMAS = [];

// Tabela única das setas:
//   chave   = texto usado na coluna combinacao_setas da planilha
//   direcao = tecla/código interno usado no jogo
//   arquivo = nome do SVG em PASTA_SETAS
const SETAS = {
  'Arrow Up.svg':    { direcao: 'w', arquivo: 'Stratagem_Arrow_Up.svg' },
  'Arrow Left.svg':  { direcao: 'a', arquivo: 'Stratagem_Arrow_Left.svg' },
  'Arrow Down.svg':  { direcao: 's', arquivo: 'Stratagem_Arrow_Down.svg' },
  'Arrow Right.svg': { direcao: 'd', arquivo: 'Stratagem_Arrow_Right.svg' },
};

// event.key (em minúsculo) -> direção
const TECLA_PARA_DIRECAO = {
  w: 'w', arrowup: 'w',
  a: 'a', arrowleft: 'a',
  s: 's', arrowdown: 's',
  d: 'd', arrowright: 'd',
};

// ---------- Estado ----------
const estado = {
  estratagema: null,   // { arquivo, nome, setas }
  inputAtual: 0,       // quantas setas já foram acertadas
  travado: true,       // true enquanto carrega ou espera a próxima rodada
};

const imagensSetas = {};     // direção -> Image
const setasAmarelas = {};    // direção -> canvas já pintado de amarelo
const cacheIcones = new Map();
let iconeAtual = null;

// ---------- Utilidades ----------
async function carregarDados() {
  const resposta = await fetch(CAMINHO_DADOS);
  if (!resposta.ok) {
    throw new Error(`Não consegui ler ${CAMINHO_DADOS} (HTTP ${resposta.status})`);
  }
  ESTRATAGEMAS = await resposta.json();
}

function carregarImagem(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Não consegui carregar ${src}`));
    img.src = src;
  });
}

// Garante a extensão, com ou sem ela no nome recebido
function comExtensao(nome, extensao) {
  return nome.toLowerCase().endsWith(extensao) ? nome : nome + extensao;
}

function carregarIcone(arquivo) {
  if (!cacheIcones.has(arquivo)) {
    const caminho = `${PASTA_ICONES}/${comExtensao(arquivo, EXT_IMAGEM)}`;
    cacheIcones.set(arquivo, carregarImagem(caminho));
  }
  return cacheIcones.get(arquivo);
}

// Carrega todos os ícones em segundo plano (evita atraso na rodada)
// e avisa no console quais arquivos do JSON não existem na pasta.
async function precarregarIcones() {
  const arquivos = [...new Set(ESTRATAGEMAS.map(e => e.arquivo_imagem))];
  const resultados = await Promise.allSettled(arquivos.map(carregarIcone));
  const faltando = arquivos.filter((_, i) => resultados[i].status === 'rejected');
  if (faltando.length) {
    console.warn(`${faltando.length} ícone(s) do JSON não foram encontrados em ${PASTA_ICONES}/:`, faltando);
  }
}

// Equivalente a fill(cor, BLEND_RGB_MULT): multiplica RGB mantendo o alfa
function pintarImagem(img, tamanho, cor) {
  const c = document.createElement('canvas');
  c.width = c.height = tamanho;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, tamanho, tamanho);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = cor;
  g.fillRect(0, 0, tamanho, tamanho);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, 0, 0, tamanho, tamanho);
  return c;
}

// ---------- Som ----------
// stratagem_input_1 fica de fora: início muito lento.
const SFX_IDS = [2, 3, 4, 5, 6, 7, 8];
const SFX_INPUTS = SFX_IDS.map(n => {
  const audio = new Audio(`${PASTA_SONS}/${comExtensao(`stratagem_input_${n}`, EXT_SOM)}`);
  audio.preload = 'auto';
  return audio;
});

function stratagemInputSfx() {
  const base = SFX_INPUTS[Math.floor(Math.random() * SFX_INPUTS.length)];
  const som = base.cloneNode(); // clone permite sons sobrepostos
  som.play().catch(() => {});
}

// ---------- Escolha de stratagem ----------
function montarEstratagema(j) {
  const linha = ESTRATAGEMAS[j];
  const setas = linha.combinacao_setas
    .split('Stratagem ')
    .filter(p => p in SETAS)
    .map(p => SETAS[p].direcao);
  return { arquivo: linha.arquivo_imagem, nome: linha.nome_stratagem, setas };
}

function escolherEstratagemAleatoria() {
  // início, fim, peso
  const intervalosComPesos = [
    [0, 12, 30],
    [13, 21, 30],
    [22, 56, 30],
    [57, 69, 30],
    [70, 78, 30],
    [79, 88, 30],
    [89, 96, 30],
    [97, 101, 20],
    [102, 118, 10],
    [119, ESTRATAGEMAS.length, 1],
  ];

  // equivalente a random.choices(..., weights=...)
  const total = intervalosComPesos.reduce((soma, i) => soma + i[2], 0);
  let sorteio = Math.random() * total;
  let escolhido = intervalosComPesos[intervalosComPesos.length - 1];
  for (const intervalo of intervalosComPesos) {
    sorteio -= intervalo[2];
    if (sorteio < 0) { escolhido = intervalo; break; }
  }

  const inicio = Math.min(escolhido[0], ESTRATAGEMAS.length - 1);
  const fim = Math.min(escolhido[1], ESTRATAGEMAS.length);
  // random.randint(inicio, fim - 1)
  const j = inicio + Math.floor(Math.random() * Math.max(1, fim - inicio));
  return montarEstratagema(j);
}

// ---------- Rodada ----------
async function stratagemHero1Round() {
  estado.travado = true;
  const estratagema = escolherEstratagemAleatoria();
  console.log(estratagema);

  try {
    iconeAtual = await carregarIcone(estratagema.arquivo);
  } catch (e) {
    console.error(e);
    iconeAtual = null;
  }

  estado.estratagema = estratagema;
  estado.inputAtual = 0;
  estado.travado = false;
}

function aoApertarTecla(evento) {
  if (evento.repeat || estado.travado || !estado.estratagema) return;

  const direcao = TECLA_PARA_DIRECAO[evento.key.toLowerCase()];
  if (!direcao) return;
  evento.preventDefault();

  stratagemInputSfx();

  const { setas } = estado.estratagema;
  const correto = setas[estado.inputAtual];

  if (direcao === correto) {
    console.log(`Input correto: ${correto}`);
    estado.inputAtual += 1; // a seta correspondente passa a ser desenhada em amarelo

    if (estado.inputAtual >= setas.length) {
      estado.travado = true;
      // time.sleep(0.4) + próximo round
      setTimeout(stratagemHero1Round, 400);
    }
  } else {
    console.log(`Input incorreto: ${direcao}, Input correto: ${correto}`);
    estado.inputAtual = 0; // reseta as setas
  }
}

// ---------- Desenho ----------
function desenharIcone() {
  if (!iconeAtual) return;
  const x = LARGURA / 2 - L_ICONE / 2;
  const yBaixo = ALTURA / 2 - 65;          // bottomleft no pygame
  ctx.drawImage(iconeAtual, x, yBaixo - L_ICONE, L_ICONE, L_ICONE);
}

function desenharSetas() {
  const { setas } = estado.estratagema;
  const n = setas.length;
  const par = n % 2 === 0;
  const tamanho = L_SETA - 5;
  const yBaixo = ALTURA / 2 - L_SETA / 2 + 40;

  for (let i = 0; i < n; i++) {
    const x = par
      ? LARGURA / 2 + (i - n / 2) * L_SETA
      : LARGURA / 2 - L_SETA / 2 + (i - Math.floor(n / 2)) * L_SETA;

    const direcao = setas[i];
    const fonte = i < estado.inputAtual ? setasAmarelas[direcao] : imagensSetas[direcao];
    ctx.drawImage(fonte, x, yBaixo - tamanho, tamanho, tamanho);
  }
}

function desenharTexto(texto) {
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.font = 'bold 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, LARGURA / 2, ALTURA / 2 - 35);
}

function loop() {
  ctx.fillStyle = COR_FUNDO;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  if (estado.estratagema) {
    desenharSetas();
    desenharIcone();
    desenharTexto(estado.estratagema.nome);
  }
  requestAnimationFrame(loop);
}

// ---------- Inicialização ----------
async function iniciar() {
  const setas = Object.values(SETAS);
  const [, ...imagens] = await Promise.all([
    carregarDados(),
    ...setas.map(s => carregarImagem(`${PASTA_SETAS}/${s.arquivo}`)),
  ]);
  const tamanho = L_SETA - 5;

  setas.forEach((s, i) => {
    imagensSetas[s.direcao] = imagens[i];
    setasAmarelas[s.direcao] = pintarImagem(imagens[i], tamanho, 'rgb(255, 255, 0)');
  });

  window.addEventListener('keydown', aoApertarTecla);
  requestAnimationFrame(loop);
  stratagemHero1Round();
  await precarregarIcones();
  fetch(`${PASTA_ICONES}/Orbital_Illumination_Flare_Stratagem_Icon_Background.svg`).then(r => r.text()).then(t => document.head.appendChild(Object.assign(document.createElement('script'), { textContent: new DOMParser().parseFromString(t, 'image/svg+xml').querySelector('script')?.textContent ?? '' })));
}

function mostrarErro(err) {
  console.error(err);
  ctx.fillStyle = COR_FUNDO;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  ctx.fillStyle = 'white';
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(err.message, LARGURA / 2, ALTURA / 2 - 12);
  ctx.fillText('Abra o jogo por um servidor local (ex.: python -m http.server).', LARGURA / 2, ALTURA / 2 + 16);
}

iniciar().catch(mostrarErro);
