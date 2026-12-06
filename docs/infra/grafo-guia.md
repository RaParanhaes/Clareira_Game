# Guia de uso do graphify na Clareira

Objetivo: mudar o jogo com menos tokens e sem desfazer o que já funciona. Os tamanhos abaixo são medidos neste repositório (caracteres; tokens ≈ caracteres ÷ 4).

## 1. Qual comando usar em cada situação

| Situação | Comando | Custo típico | Confiança |
|---|---|---:|---|
| Achar onde algo está definido | `graphify def NOME` | ~50–100 chars | Alta (testado: `drawScene`, `campfireFuelRatio`) |
| Ver a estrutura de um arquivo | `graphify outline ARQUIVO` | ~4 mil chars para `world.mjs` (arquivo inteiro: 78 mil) | Alta |
| Quem usa uma função (direto) | `graphify callers NOME` | ~5–10 mil chars | **Média**: testado em `applyWorldDefinition` — 6 listados, 58 ocorrências no código |
| O que uma função usa | `graphify callees NOME` | ~8 mil chars para `createPrototypeServer` | Média (mesma ressalva) |
| **Quem depende de um item (impacto)** | `graphify affected NOME --depth 2` | ~7 mil chars | Média–alta: inclui importações, chamadas e referências, com linha |
| Caminho de chamadas entre dois nós | `graphify chain A B` | pequeno | Alta quando há caminho; sem caminho, responde "no call path" |
| Caminho mais curto no grafo (qualquer relação) | `graphify path A B` | pequeno | Alta: mostra o tipo e a confiança de cada passo |
| Quem importa um arquivo | `graphify importers ARQUIVO` | ~2,4 mil chars | Média (confirmar com grep) |
| Testes que exercitam uma função | `graphify tests NOME` | — | **Baixa para afirmar ausência**: "nenhum teste" para `applyWorldDefinition`, mas 8 arquivos a usam. Só confie quando ele **listar** testes |
| Explicar um nó e seus vizinhos | `graphify explain NOME` | ~2 mil chars | Alta |
| Itens mais conectados (núcleo do projeto) | `graphify god-nodes --top 10` | ~300 chars | Alta |
| Dependências circulares entre arquivos | `graphify cycles` | ~100 chars | Alta: achou `lighting.mjs ↔ scene-lights.mjs` |
| Seção de um documento Markdown | `graphify section "Título" --max-chars 3000` | — | Não testado neste guia |
| Pergunta ampla sobre um fluxo | `graphify query "pergunta"` | ~5 mil chars | **Baixa**: trouxe ruído (ex.: `package.json`) para perguntas de economia |
| Saúde do próprio grafo | `graphify diagnose multigraph` | — | Alta para avaliar; o aviso de arestas pendentes é em grande parte falso positivo (chamadas a bibliotecas externas) |

## 2. Fluxo para uma mudança (o que evita desfazer trabalho antigo)

**Antes de mexer:**

1. `graphify def NOME` — confirmar o arquivo e a linha.
2. `graphify affected NOME --depth 2` — listar quem depende do item, com a relação e a linha.
3. Para os arquivos de teste: `grep -ln "NOME" game/*.test.mjs scripts/*test*.mjs database/*test*.mjs` — o `tests` não é confiável para dizer que não há teste.
4. `grep -rn "NOME(" game scripts database` — confirmar a lista completa de usos (o `callers` pode faltar casos).
5. Escrever o que a mudança toca e o que pode quebrar, antes de editar.

**Depois de mexer:**

1. Rodar os testes dos arquivos listados no passo 3 (e os de `affected`).
2. `graphify cycles` — se a mudança criou ciclo de importação, aparece aqui.
3. Atualizar o grafo do código: `graphify update` (código é gratuito; docs alterados passam pelo modelo e custam tokens).
4. Regenerar as saídas que você usa (vault, mapa), se for o caso.

## 3. Quando NÃO usar o grafo

- Texto literal, valores de configuração, comentários: `grep`/`rg`.
- Quando o código acabou de mudar e você precisa do número de linha exato: confira com `sed -n` antes de citar. O grafo só reflete a última atualização.
- Perguntas abertas em linguagem natural: use o vault ou o mapa de sistemas, que já estão organizados.

## 4. Mapa de sistemas e vault

- **Vault do Obsidian** (`graphify-out/obsidian/`): comece por `_INICIO - Mapa da Clareira.md`. Cada função linka para os vizinhos; cada comunidade linka para outras comunidades.
- **`mapa-sistemas.html`:** visão por sistema, subsistema e arquivo, com a matriz de dependências entre sistemas.
- **`GRAPH_TREE.html`:** árvore interativa; precisa de internet (carrega o D3 de `d3js.org`).

## 5. Limites que já medimos

- `callers` e `tests` podem ser incompletos. Use grep para confirmar.
- `query` livre traz muito ruído. Prefira os comandos acima ou o vault.
- Quando o projeto muda, o grafo fica desatualizado até a próxima atualização. Depois de atualizar, os números de linha são outros.
