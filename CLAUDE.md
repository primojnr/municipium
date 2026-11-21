# Municipium

Jogo de gestão urbana em escala macro (nome do latim, "município"): o jogador é o prefeito por cem anos, num terreno real de qualquer lugar do mundo. Ele traça ruas, define zonas e leis, ergue equipamentos públicos e negocia apoio político; casas e comércio vêm da iniciativa privada por demanda. Pessoas aparecem como fluxos. Visão completa no estudo publicado (arquivo `municipio-em-fluxo.html` na raiz, que é só referência e não faz parte do jogo).

O dono do projeto não programa: ele dirige e testa no navegador. Toda a interface e os textos do jogo são em português do Brasil.

## Comandos

- `npm run dev`: abre o jogo em http://localhost:5173
- `npm test`: testes (Vitest, sem navegador)
- `npm run typecheck`: verificação de tipos
- `npm run build`: versão final em `dist/`

## Estrutura

- `src/data/`: leitura de dados reais (relevo Terrarium da AWS; mapa vetorial do OpenStreetMap pelo OpenFreeMap, para água, nomes, ruas e prédios; nome do lugar pelo Nominatim; clima de dez anos da reanálise ERA5 pelo Open-Meteo, sem chave; sol e escoamento da chuva calculados aqui) e o "pacote do lugar" (`place.ts`). Funções puras sempre que possível, com testes ao lado. (CARTO não serve: devolve imagem de bloqueio sem chave; Overpass era lento demais.)
- `src/render/`: desenho com Three.js (câmera ortográfica de maquete, shaders próprios).
- `src/ui/`: painéis em React.
- `src/sim/` (a partir do Marco 1): regras do jogo. Não pode importar nada de `render/` nem `ui/`, para rodar sem tela em testes de cem anos.

## Convenções

- Plano local em metros: x para leste, z para o sul (norte em -z). Grades de altitude têm linha 0 ao norte e coluna 0 a oeste.
- Crédito "© colaboradores do OpenStreetMap" sempre visível quando houver dado do OSM.
- Estética: prancha de arquitetura (papel claro, curvas de nível, volumes brancos com contorno, vegetação chapada). Não usar Frostpunk 2 nem RimWorld como referência positiva.
- Comentários de código em português.

## Interface (design system)

Tokens e regras em `src/ui/styles.css`; medidas compartilhadas em `src/ui/layout.ts`.

- Fundo papel claro; painéis em vidro fosco claro (classe `.glass`), cantos de 3 px, linhas de 1 px.
- Títulos em Archivo condensado e pesado, maiúsculo; botões, rótulos e números em JetBrains Mono.
- Ícones só da biblioteca Lucide (`lucide-react`), tamanhos em `src/ui/icons.ts`. Nada de setas ou símbolos digitados no texto.
- Composição de toda tela: margem de 24 px; coluna de comando à esquerda (cabeçalho com voltar + título, corpo com dados, rodapé com uma única ação principal); o mundo centralizado na área livre à direita; controles que mexem no mundo numa barra de vidro embaixo, na área livre; estado do jogo no canto superior direito; créditos no canto inferior direito.
- Texto mínimo: título de até quatro palavras, dado = ícone + número + rótulo curto, explicação só em dica (`title`). Não inventar informação de jogo (ex.: duração da partida).

## Fluxo de telas

Tela inicial (só "MUNICIPIUM" e "Novo município"; globo girando inclinado no canto, sem nomes, sem zoom, sem trocar de resolução) → globo para escolher o ponto (o globo se recentraliza; nomes só aparecem ao aproximar; marcar um ponto voa até ele e mostra a leitura) → "Ver detalhes" (terreno em 3D, dados do terreno e do clima, simulação de sol por mês e hora, chuva forte com enxurrada e vento do mês) → "Fundar aqui" → jogo.
A partida não tem duração fixa.
Tudo novo entra nesse fluxo, nunca como bancada de teste solta. Escala vertical sempre 1:1, sem controle de exagero.
A área jogável começa com 2,5 km de raio (`START_RADIUS`) e vai crescer com desbloqueios; o horizonte em volta tem 50 km de lado.

## Marcos

- Marco 0 (feito): globo com relevo real, escolha do ponto, leitura (água, morro, chão plano), terreno da área inicial com horizonte.
- Pendente do Marco 0: solo e fertilidade de verdade (fonte candidata: SoilGrids).
- Próximos: ruas traçadas pelo jogador e lotes; tempo (um mês como um dia); pessoas e fluxos; Câmara e capital político.
