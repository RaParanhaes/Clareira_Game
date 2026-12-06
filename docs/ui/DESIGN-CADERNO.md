# Design: Caderno único e HUD mínimo

Status: **proposta para aprovação do dono** (nada foi construído nem apagado).
Escolha do dono: opção A, "Caderno único". Papéis: Opus/Sonnet planejam e avaliam; **todo código é do Haiku 5.5** (esforço conforme a dificuldade); validação por outro agente, com capturas.
Substitui, em parte, os lotes C e E de `PLANO-MELHORIA-MENUS.md`. O lote D (kit visual) passa a ser a base deste desenho.

## Intenção e por quê

Hoje a interface tem 6 itens no menu lateral, 8 diálogos separados, 3 painéis soltos e 33 botões de toque (31 escondidos num menu "Ações"). O mapa tem 3 entradas; moedas, som e "Próximo passo" aparecem repetidos; a Ajuda cobre o minimapa; o aviso (toast) cobre a barra de itens; vários alvos de toque têm menos de 44 px. O dono pediu para rever localização, itens e quantidade de menus e refazer do zero.

Objetivo: no jogo, só o essencial na tela; todo o resto num único objeto (o Caderno), com a mesma linguagem visual dos avisos (madeira com trepadeira, papiro rasgado, lanternas; montanhas, estrelas e vagalumes como fundo).

### Metas
- Cada coisa tem um único lugar (sem duplicações).
- Desktop: no máximo 5 grupos fixos na tela. Celular: no máximo 6.
- Nenhum elemento cobre outro nem a cena de forma permanente.
- Alvos de toque de pelo menos 44 px.
- O mundo continua legível: nada de painel sobre o personagem.

### Não metas / anti-metas
- Não trocar de engine, nem mexer em regras de servidor, economia ou persistência.
- Não esconder funções importantes em submenus fundos (no máximo 2 níveis: aba → seção).
- Não animar o que o jogador não pediu; respeitar movimento reduzido.
- Não reutilizar arte de outros jogos.

## Estrutura nova

### Na tela (desktop 1440×900)

```
┌──────────────────────────────────────────────────────────┐
│ Bosque das Brasas · clima            ┌─ Minimapa ─┐     │
│          ♥ ████████ 42/42            │  (fixo)    │     │
│                                      └────────────┘     │
│                                         [📖 Caderno]    │
│                                                          │
│                    (mundo)                               │
│                                                          │
│               Próximo passo: faça um machado…            │
│        [1][2][3][4][5][6][7][8][9]   ← barra de itens   │
│ [💬 Conversa ▸]                                          │
└──────────────────────────────────────────────────────────┘
```
Grupos fixos: (1) título e clima, (2) vida, (3) minimapa com o botão Caderno logo abaixo, (4) barra de itens com o chip "Próximo passo" acima, (5) conversa recolhível. "Mundo ao vivo" sai da tela e vai para a aba Opções.

### Na tela (celular 390×844)

```
┌ [📖] Bosque das Brasas ┌Mini┐┐
│        ♥ ████ 42/42    └────┘│
│                              │
│          (mundo)             │
│    Próximo passo… (chip)     │
│ [1][2][3][4][5][6][7][8][9]  │
│ [💬]            [Ações][Usar][Correr] │
└──────────────────────────────┘
```
Grupos fixos: Caderno, título, minimapa, vida, barra de itens, barra de toque (conversa, Ações, Usar, Correr). Os 31 botões de Ações viram uma folha inferior com 4 grupos: Ferramentas e construção · Combate e habilidades · Social e gestos · Extras (voo, poções).

### O Caderno (um diálogo, cinco abas)

Cabeçalho: medalhão da aba, título, moedas (ouro, prata, bronze) e botão fechar (≥44 px). Abas como marcadores de madeira; no celular, abas em fita rolável no topo.

| Aba | Conteúdo (hoje espalhado em…) |
|---|---|
| **Mochila** | Inventário por páginas, equipamento, bolsa, receitas de fabricação, inspetor de item. (Inventário, Conversa de receitas) |
| **Mapa** | Mapa do mundo, busca, destinos e viagens entre dimensões, teleporte. (Destinos, mapa, minimapa ao tocar) |
| **Personagem** | Nome, aparência, atributos, técnicas, pontos de progressão. (Jogador, Aparência, Atributos, Técnicas) |
| **Ajuda** | Para começar, atalhos, custos e receitas, Próximo passo completo. (Ajuda lateral, "Mais atalhos") |
| **Opções** | Som, zoom da câmera, tela inteira, desempenho, mover painéis, estado da conexão ("Mundo ao vivo"), sair. (Configurações, Jogador) |

Quem é da equipe vê, em Opções, o botão **Ferramentas** que abre o painel atual da equipe (primeira fase; fundir no Caderno fica para depois).

### O que NÃO entra no Caderno
Atendimento de lugares (contextual, tecla E), confirmações (poção, técnica), construção do quarto e detalhe do móvel (contextuais no quarto), tutorial de chegada, avisos emoldurados, entrada/login. As confirmações passam a usar o controlador comum de painéis.

### Atalhos
`I` abre a Mochila · `N` abre o Mapa · `F1` abre a Ajuda · `Esc` abre o Caderno na última aba (e fecha se já aberto) · `Enter` foca a conversa · `1–9` itens. Os demais atalhos de ação (E, F, G, H, P…) não mudam. Tecla M não é alterada.

### Comportamento
- Um único `<dialog>` registrado no controlador comum (`panel-controller.mjs`); cada aba é uma rota. Esc/Voltar/Fechar como em `docs/INTERACTION-PANELS.md`; foco volta ao controle de origem; movimento é bloqueado enquanto aberto.
- Abas navegáveis por teclado (setas), `role="tablist"`, foco visível.
- A última aba usada é lembrada na sessão.
- Atualizações do servidor não trocam a aba nem apagam o que a pessoa digitou.

## Direção visual

**Correção do dono (18/11): a moldura grande com trepadeira e lanternas é o estilo de AVISO, não de todo menu.** Os exemplos do dono (aviso de manutenção, papiro rasgado, cena de montanhas e vagalumes) mostram a *linguagem* — madeira, papiro, o X, os botões, os detalhes —, não um molde para repetir em tudo. O Caderno e o HUD usam essa linguagem de forma leve e própria: painéis de madeira simples (como a `.quickbar` atual, com bisel de pixels), páginas de papiro, botões e abas de madeira, no máximo um detalhe pequeno de folha. A moldura `frame.png` (trepadeira, lanternas, medalhão) fica reservada para avisos e telas especiais (manutenção, notícias, presente). O Caderno do desktop deixa de ser travado em 3:2.

**Segunda correção do dono (18/11, após o kit v3): "muito amadeirado, até o minimapa, e ruim de ler".** O kit v3 (K1/K2) foi reprovado. Regras novas, acima de qualquer texto abaixo:
1. **Legibilidade primeiro.** Nada de veios, ruído ou textura atrás de texto. Texto de corpo com contraste mínimo de 7:1, tamanho mínimo 14 px no desktop e 15 px no celular, fonte limpa. Papiro com pouco ruído.
2. **Madeira só como acento**, não como material de tudo. O HUD (título, vida, minimapa, barra de itens, chat, botão Caderno, barra de toque) usa painéis translúcidos escuros, de bordas finas em latão/âmbar e cantos chanfrados, no mesmo espírito legível do HUD atual do jogo. Madeira lisa (sem veios) aparece só em peças pequenas e pontuais, como a moldura do Caderno e as abas, se o dono aprovar. O minimapa NÃO é de madeira.
3. **Todo mockup e toda captura de design usa o JOGO REAL como fundo** (captura limpa do canvas, sem o HUD antigo), nunca cena de arte nem captura com HUD velho. O fundo do Caderno é o jogo com blur.
4. Os kits K1 e K2 ficam como histórico; a próxima rodada (v4) parte destas regras.

Texto abaixo mantido como referência de materiais; onde falar de moldura com nine-slice, vale a correção acima.
- Moldura (somente avisos): madeira com trepadeira e lanternas (`game/art/aviso/frame.png`); página: papiro rasgado (`paper.png`) com as informações dentro.
- Fundo atrás do Caderno (desktop): cena de montanhas, estrelas e vagalumes (`scene-clean.webp`, `mist.png`), escurecida e desfocada; vagalumes em CSS, desligados com movimento reduzido; sem fundo animado no celular.
- Peças do HUD (slot de item, botão, chip, moldura do minimapa): SVG/CSS, escala de pixel inteira, tokens `--clareira-*`.
- Arte nova gerada só entra depois de aprovação do dono; internet apenas como referência de sensação.

## Abordagens consideradas
- **A. Caderno único com HUD mínimo (escolhida pelo dono):** 1 botão e 1 painel com 5 abas; menos menus e mais coerência visual; exige mover conteúdo de 5 diálogos.
- B. Dock inferior de ícones: familiar no celular, mas mantém vários diálogos e disputa espaço com a barra de itens.
- C. Faixa lateral de ícones: menor mudança, mas é a que menos reduz a quantidade de menus.

## Como construir (decisões do planejador, sujeitas à aprovação)
1. **Casca refeita do zero, conteúdo reaproveitado onde der.** O HTML/CSS dos menus, da barra lateral e dos diálogos antigos é substituído. Os ids e `data-*` que `main.js`, testes e scripts usam são mantidos dentro das abas (ex.: `#inventory-grid`, `#sound-toggle`, `#world-map-canvas`, `#quickbar`, `#mini-map-toggle`), para não reescrever lógica que funciona. O que for removido (menu lateral, `#game-help`, `.touch-controls` morto, overrides duplicados) é apagado de verdade.
2. **Módulos novos em vez de crescer o `main.js`:** `game/caderno.mjs` (abas, atalhos, foco), `game/hud-layout.css` e `game/caderno.css` (os dois substituem os blocos antigos de `style.css`).
3. **Chave do HUD arrastável (`clareira:hud-layout:v1`):** migrada ou descartada com versão nova; nunca deixar posição salva inválida.
4. **Moedas:** só no cabeçalho do Caderno e em avisos de ganho/gasto (decisão do planejador; o dono pode pedir um chip no HUD).
5. **Ferramentas da equipe:** continuam um diálogo próprio, aberto de Opções.
6. **Barra de itens no celular:** 9 espaços colados, largura total, alvo de toque ≥44 px de altura.
7. **Minimapa e botão Caderno:** o lote B (minimapa calmo) entra antes; a refação usa a posição dele.

## Decisões fechadas após a revisão do construtor (calls do planejador)

Estas respostas vêm da leitura do código; o dono pode mudar qualquer uma.
1. **Abas = estado interno do Caderno**, não rotas empilhadas do controlador. O Caderno é uma rota só (`caderno`); Esc fecha o Caderno inteiro. Trocar de aba não empilha. Cada aba tem atualização incremental (sem recriar o DOM), para não apagar busca do mapa nem o nome digitado.
2. **Esc:** primeiro cancela o modo de construção do quarto ou fecha menu/folha aberto; só se não houver nada disso abre o Caderno.
3. **Atalhos:** `I` → Mochila, `N` → Mapa (só na clareira, como hoje), `F1` → Ajuda (com `preventDefault`). Com o Caderno aberto, trocam de aba; `Esc` fecha. Aba lembrada em variável de módulo (não sobrevive a recarregar).
4. **Mapa na aba:** canvas redimensionado e redesenhado ao entrar na aba, com `ResizeObserver`; nenhuma aba escondida mantém `requestAnimationFrame` rodando.
5. **Aparência:** seção dentro da aba Personagem (não um segundo diálogo, porque só um diálogo pode ficar aberto). A animação do preview só roda com a aba visível.
6. **Nome de usuário e Sair:** na aba Opções.
7. **Chip "Próximo passo":** o clique leva à aba Mochila, seção Receitas.
8. **Confirmações (poção e técnica):** fecham o Caderno e, ao terminar, o reabrem na mesma aba.
9. **Chat recolhido:** mostra a última mensagem numa linha; Enter ou toque expande. Estado inicial: recolhido.
10. **Barra de itens no celular:** 9 espaços colados em largura total, altura ≥44 px; a largura pode ficar entre 40 e 43 px em telas de 360–390 px (exceção registrada). Em horizontal (844×390) a barra fica compacta, não some.
11. **Moedas:** um único conjunto de ids no cabeçalho do Caderno; o teste correspondente é atualizado.
12. **Selo de pontos de progressão:** no botão Caderno e na aba Personagem.
13. **Ferramentas da equipe:** o botão em Opções herda a regra de visibilidade por permissão de `#staff-tools-toggle`.
14. **Tutorial de chegada:** os seletores que ele esconde (`.top-actions`, `.quickbar`, `.mini-map`, `.chat-form`, etc.) são remapeados para o HUD novo; o passo "aparência" aponta para o botão Caderno e não abre o Caderno sozinho.
15. **Ícones:** SVG no sprite existente (`#i-…`), com ícones novos de livro e conversa; sem emoji.
16. **Fundo do Caderno (corrigido pelo dono em 18/11): é o JOGO de verdade, com efeito de desfoque (blur).** Nada de imagem estática atrás. O `<dialog>` usa `::backdrop` com `backdrop-filter: blur(...)` e leve escurecimento por cima do canvas, que continua rodando. No desktop o blur é moderado (ex.: 6 px); no celular o Caderno é tela cheia e dispensa blur. Sem imagens novas de fundo. Medir o custo do blur em celular fraco (a verificação de desempenho do lote 6 inclui isso) e, se pesar, reduzir o raio ou trocar por escurecimento sem blur nessa condição. A cena de arte dos mockups era só um substituto do mundo.
17. **Moldura:** nine-slice por CSS; se as lanternas distorcerem no mockup, a moldura é refeita (arte nova só com aprovação do dono).
18. **Arrastar painéis: REMOVIDO (decisão do dono).** O HUD novo é fixo. Saem "Mover painéis", "Restaurar painéis", `createDraggableHud`, `draggable-hud.mjs` (se nada mais o usar), o teste `game/draggable-hud-vps.test.mjs` e os scripts `scripts/browser-hud-drag-check.mjs`/`browser-hud-night-check.mjs` que dependerem dele. A chave `clareira:hud-layout:v1` é apagada do armazenamento do navegador na primeira carga da versão nova (uma vez), para não deixar posição salva órfã.
19. **Testes e manifesto:** cada lote atualiza os testes que leem `index.html`/CSS que ele quebra (`inventory-ui`, `mobile-controls`, `ui-celular`, `draggable-hud-vps`, `chat-ui`, `crafting-guide`, `share-target-ui`, `loading-critical-style`) e põe arquivos novos no manifesto e no cache de ativos; o lote 6 só fecha o que sobrar. Cada lote termina com `node --test` dos testes afetados e `npm run content:check`.

## Lotes e ordem (todos pelo Haiku, avaliados por mim e por outro agente)
0. **Mockup estático** (HTML/CSS, sem lógica) do HUD e das 5 abas, desktop e celular, para o dono aprovar a imagem. Esforço medium–high.
1. **Casca do Caderno:** `caderno.mjs`, diálogo, abas, atalhos, controlador de painéis, foco. Esforço medium.
2. **Mochila e Mapa** (mover conteúdo e ligar ids). Em paralelo com o 3, em arquivos separados. Esforço medium.
3. **Personagem, Ajuda e Opções.** Esforço medium.
4. **HUD novo:** título, vida, barra de itens, chip Próximo passo, conversa recolhível; remover menu lateral e Ajuda lateral. Esforço medium.
5. **Celular:** barra de toque e folha "Ações" em 4 grupos. Esforço medium–high.
6. **Limpeza e testes:** apagar CSS e HTML mortos, atualizar os testes que leem `index.html`, novo `scripts/browser-caderno-check.mjs`. Esforço low–medium.

Branch: `feat/ui-caderno`, criada da `main` depois que os lotes A e B forem integrados (ou rebaseada sobre eles).

## Como será avaliado
Ciclo do `CLAUDE.md`: sandbox com data e hora fixas; capturas antes e depois em 1440×900, 390×844, 320×640 e horizontal 844×390; testes focados; checagem de teclado e toque; contagem de elementos fixos e de sobreposições; resultado enviado ao dono. Commit só depois da aprovação das imagens; PR só com autorização explícita.

## Fora do escopo desta entrega
Fundir as Ferramentas da equipe no Caderno; novo editor de avisos; redesenho dos painéis de atendimento de lugares; mudanças de conteúdo do jogo.
