# Plano de melhoria da interface e dos menus

Status: proposta para aprovação do dono. Nenhum código foi alterado.
Divisão de papéis (regra do dono): Opus/Sonnet só planejam e avaliam; **toda implementação é feita pelo modelo mais leve (Haiku 5.5)**, com esforço ajustado à dificuldade de cada lote. Validação final por outro agente (Codex), com capturas.

## Diagnóstico (do código atual)

1. **Manutenção entra e sai logo.** `infra/manutencao/index.html` consulta a página a cada 8 s e recarrega assim que o servidor responde sem o cabeçalho `x-clareira-maintenance`. Não existe tempo mínimo, nem conferência de que o jogo realmente subiu e está pronto. O aviso dentro do jogo (`scripts/prototype-server.mjs:4720`) é um texto fixo, sem estado, horário nem etapas.
2. **Minimapa atualiza o tempo todo.** `requestMiniMapRedraw()` é chamado a cada snapshot do servidor (`game/main.js:2520`) e redesenha a cada ~100 ms, mesmo parado. Além do custo, a imagem "pisca" e distrai.
3. **Troca de itens (barra rápida).** `.quickbar` tem 9 espaços com ícones pequenos (21–28 px), vários overrides de CSS empilhados (`style.css` linhas 348, 420, 645, 705, 798, 1427, 1488) e some em telas baixas. As miniaturas não seguem uma moldura única.
4. **Família visual dividida.** Os avisos feitos com o Codex (moldura de madeira com trepadeira e lanternas, papiro, medalhão; `game/art/aviso/`, `game/avisos-modelos/`) são bonitos, mas o resto do HUD (menu lateral, chat, barra, minimapa) usa outra linguagem. Falta um kit de HUD único.

## Meta e anti-metas

- Meta: HUD calmo, legível e da mesma família visual dos avisos; manutenção previsível e honesta.
- Anti-metas: não trocar de engine; não mexer em regras de servidor/economia; não prometer horário falso de retorno; não animar nada que o jogador não pediu.

## Lotes (arquivos separados; podem rodar em paralelo quando indicado)

### Lote A — Manutenção que espera e confere (prioridade 1)
Executor: Haiku 5.5, esforço medium.
- Página `infra/manutencao/`: etapas visíveis ("Baixando atualização", "Conferindo arquivos", "Organizando", "Quase pronto") e **tempo mínimo de permanência configurável (padrão 90 s)**, contado desde o início da manutenção.
- Só volta ao jogo depois de: tempo mínimo cumprido **e** `/health` ok **e** `/update-version` estável por 2 leituras **e** sem o cabeçalho de manutenção. Se o jogo cair de novo em 30 s, volta à manutenção sem laço.
- Passou da previsão: "continua em andamento", nunca uma hora inventada.
- Aviso dentro do jogo (`game/framed-notice.mjs`): mesmo cartão, mensagem "manutenção começa em X", botão Entendi; não fecha sozinho.
- Fora de escopo agora: estado operacional em PostgreSQL e gate de login (descritos em `docs/audits/atualizacao-e-manutencao.md`; viram lote próprio depois).
- Teste: script com `timeout`, servidor temporário fora das portas 8099/8100, simulando a troca do cabeçalho; confirma que não recarrega antes do mínimo.

### Lote B — Minimapa calmo (prioridade 1, independente do A)
Executor: Haiku 5.5, esforço low–medium.
- Redesenhar só quando o jogador muda de célula/chunk, quando a exploração ganha chunk novo, ou quando o mapa abre/fecha. Parado = zero redesenho.
- Mapa base em canvas separado; só o ponto do jogador se move, com interpolação suave.
- Extrair para módulo novo `game/mini-map.mjs` em vez de crescer o `main.js`.
- Visual com a moldura do kit (lote D); dica "Toque para expandir" só no primeiro uso.
- Teste: contador de chamadas de `drawMiniMap` parado por 5 s (esperado ≤1) e andando (proporcional à troca de célula).

### Lote C — Barra rápida e troca de itens (prioridade 2)
Executor: Haiku 5.5, esforço medium (CSS com muitos overrides).
- Consolidar os overrides de `.quickbar` em um bloco; slots de 48 px no desktop e 44 px no celular, ícones de 28–32 px.
- Slot ativo com destaque âmbar claro, número da tecla legível, contador de pilha com contraste.
- Miniaturas num mesmo "encaixe" (fundo e borda iguais).
- Ao trocar de item, prévia curta do nome (some em ~1,2 s); rolagem e teclas 1–9 continuam.
- Em telas baixas: compactar em vez de esconder.

### Lote D — Kit de HUD na família do aviso (prioridade 2, base para B e C)
Executor: Haiku 5.5, esforço medium; **arte nova só depois de aprovação visual do dono**.
- Extrair de `frame.png`/`paper.png` um kit enxuto: painel pequeno, botão, slot, cabeçalho (nine-slice em CSS) usando os tokens `--clareira-*`.
- Aplicar ao menu lateral, chat, barra rápida e minimapa. Escala inteira de pixels. Sem arte de outros jogos.

### Lote E — Menu lateral e chat (prioridade 3)
Executor: Haiku 5.5, esforço low.
- Agrupar e alinhar ao kit; chat recolhível com atalho Enter, sem cobrir a barra rápida.
- Respeitar `docs/INTERACTION-PANELS.md` e o controlador comum de painéis.

## Ordem sugerida

1. A e B em paralelo (arquivos diferentes).
2. D, com aprovação visual.
3. C, depois E.

## Como cada lote é avaliado

- Ciclo de entrega do `CLAUDE.md`: sandbox com data/horário fixos, capturas antes e depois em desktop (1440×900) e celular (390×844 e 320×640), testes focados, resultado ao dono.
- Commit só depois da aprovação do dono nas imagens; PR só com autorização explícita; uma branch por tema (`feat/ui-<tema>`) criada da `main` atualizada.
- Registro em `MODIFICACOES.md`; evidências em `~/clareira-evidencias/<data>-ui-<tema>/`.

## Decisões que precisam do dono

1. ~~Tempo mínimo de manutenção~~ — **decidido pelo dono: 90 segundos.**
2. ~~Minimapa~~ — **decidido pelo dono:** fica fixo; só atualiza (uma "carregadinha" curta) ao entrar em um chunk novo. Sem redesenho constante.
3. ~~Tema~~ — **decidido pelo dono:** o estilo de madeira com trepadeira vale para todo o HUD, junto com o papiro rasgado (informações dentro), os vagalumes e o fundo de montanhas e estrelas.

## Direção de arte do kit (lote D), conforme o dono

Referências já existentes no repositório: moldura de madeira com trepadeira e lanternas (`game/art/aviso/frame.png`), papiro rasgado (`paper.png`), cena com montanhas, estrelas e vagalumes (`game/avisos-modelos/assets/scene-clean.webp`, `mist.png`). O dono liberou: gerar, pegar na internet, melhorar o design ou fazer SVG.

Caminho recomendado (decisão do planejador, sujeita a aprovação visual):
1. **Reaproveitar a arte própria já aprovada** (moldura, papiro, cena) como base, cortando em peças nine-slice.
2. **SVG/CSS para as peças pequenas** (slot de item, botão, cabeçalho, moldura do minimapa), porque escalam com pixels inteiros e pesam pouco.
3. **Internet só como referência de sensação**; nada de copiar arte, por regra do `CLAUDE.md` (e licenças). Se for baixar um pacote livre, o dono autoriza o arquivo e a licença antes.
4. Vagalumes e estrelas como camada decorativa leve (CSS, desligada com movimento reduzido), nunca em painéis de uso frequente.
5. Arte nova gerada (Codex/imagem) passa por aprovação do dono antes de entrar.
