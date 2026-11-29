# Personagem em camadas (paper doll) - fonte da arte

Fonte do personagem camponês em camadas, renderizado no Blender (5.2.3, modo headless) em pixel art 96x96, pivô (48, 84), 8 direções, alfa binário e paleta única de 35 cores na composta. A arte foi aprovada pelo dono (rodada A7; as nove animações da rodada B1 foram aprovadas depois); a integração no jogo ainda depende da aprovação das provas de imagem (`status: owner-review-pending` no manifest).

## Rodadas e arquivos

Duas rodadas de Blender alimentam o mesmo manifest:

| Rodada | Animações | Quadros (pasta de origem, no computador do dono) | Script | Âncoras da mão |
| --- | --- | --- | --- | --- |
| A7 (aprovada) | `parado` (4 quadros), `andar`, `golpear` | `~/clareira-evidencias/2026-11-17-character-teste-camadas/A7-blender/frames` (1280 PNG) | `build-blender.py` | `mao_anchors.json` |
| B1 | `correr`, `acenar`, `andar_acenando`, `dancar`, `pular`, `sentar_chao`, `sentar_cadeira`, `agachar`, `agachar_andar` (8 quadros cada) | `~/clareira-evidencias/2026-11-19-character-animacoes/B1-blender/frames` (4608 PNG; ferramenta vazia) e `relatorio.md` na pasta acima | `build-blender-b1.py` + `poses_b1.py` | `mao_anchors_b1.json` |

- `build-blender.py`: script Blender que modela, anima (parado, andar, golpear) e renderiza os quadros. É o `script.py` da rodada A7, sem alterações.
- `build-blender-b1.py` e `poses_b1.py`: o `script.py` e as poses novas da rodada B1 (A7 + `SHOULDER_FIX`, que só liga nas animações novas: parado, andar e golpear saem idênticos). Duas linhas diferem do original de B1: a pasta de saída pode vir de `OUT_DIR` e `poses_b1.py` é lido ao lado do script (em B1 ficava na pasta de saída). Variáveis: `ANIMS`, `DIRS`, `FMAX`, `TAG`, `OUTABS`, `OUT_DIR`.
- `mao_anchors.json` e `mao_anchors_b1.json`: âncora do punho direito por animação, direção e quadro (`mao_x`, `mao_y` em pixels da célula, y para baixo; `profundidade` = distância ao eixo do corpo em direção à câmera, + = mais perto). Vão para `sockets.hand` do manifest, sem mesclar nem alterar as âncoras antigas (os dois arquivos têm animações diferentes). **Correção:** o `mao_anchors_b1.json` das evidências de B1 trazia `acenar` S e SE com 4 quadros (resto de uma prévia); aqui `acenar` foi refeito a partir das âncoras por processo (`B1-blender/dados/mao_anchors_acenar1.json` e `..._acenar2.json`), com 8 quadros nas 8 direções. As outras 8 animações são idênticas ao arquivo original.

Os quadros (5888 PNG) não ficam no repositório; ficam nas evidências do dono e se regeneram com os passos abaixo.

## O que cada passagem é

Cada quadro sai em oito PNG `<anim>_<direcao>_<quadro>_<passagem>.png` (anim `parado` 4 quadros, as outras 11 com 8; direção `S,SE,L,NE,N,NO,O,SO` = `south, southeast, east, northeast, north, northwest, west, southwest`):

| Passagem | Conteúdo |
| --- | --- |
| `corpo` | Pele, rosto, cabelo, barba, sobrancelhas, olhos e mãos. |
| `calca_botas` | Calça e botas. |
| `tunica` | Túnica, gola e mangas de linho, cinto, fivela e bolsa. |
| `gorro` | Gorro. |
| `ferramenta` | Machado inteiro na mão (só no golpear; vazia nas outras animações); é a união de `ferramenta_frente` e `ferramenta_tras`. |
| `ferramenta_frente` / `ferramenta_tras` | Partes do machado à frente / atrás do corpo. |
| `composta` | Tudo junto, referência para conferir a soma das camadas. |

Ordem de desenho: `ferramenta_tras`, `corpo`, `calca_botas`, `tunica`, `gorro`, `ferramenta_frente`.

## Como regenerar

1. Renderizar os quadros (só se a arte mudar). O script tem a pasta de saída do dono fixa em `OUT` (linha 20); defina `OUTABS` (ou `OUT_DIR`, no de B1) com a pasta de quadros. Cada processo leva de 95 a 170 s (limite do `timeout`: 300 s), então a divisão usada foi metade das direções por processo, quatro em paralelo:

   ```sh
   # variáveis: ANIMS=parado,andar,golpear  DIRS=S,SE,L,NE,N,NO,O,SO  FMAX=n  TAG=nome  OUTABS=<pasta>
   # A7 (parado, andar, golpear):
   TAG=andar1 ANIMS=andar DIRS=S,SE,L,NE   OUTABS=/caminho/A7/frames timeout 300 blender -b --factory-startup -P art-source/character-paperdoll/build-blender.py &
   TAG=andar2 ANIMS=andar DIRS=N,NO,O,SO   OUTABS=/caminho/A7/frames timeout 300 blender -b --factory-startup -P art-source/character-paperdoll/build-blender.py &
   # B1 (cada animação nova em duas metades, TAG=<anim>1 e <anim>2):
   TAG=correr1 ANIMS=correr DIRS=S,SE,L,NE OUTABS=/caminho/B1/frames OUT_DIR=/caminho/B1 timeout 300 blender -b --factory-startup -P art-source/character-paperdoll/build-blender-b1.py &
   TAG=correr2 ANIMS=correr DIRS=N,NO,O,SO OUTABS=/caminho/B1/frames OUT_DIR=/caminho/B1 timeout 300 blender -b --factory-startup -P art-source/character-paperdoll/build-blender-b1.py &
   wait
   ```

   Cada processo também grava `mao_anchors_<TAG>.json` em `OUT`/`OUT_DIR`; a união das metades de cada animação é o `mao_anchors.json` (A7) ou o `mao_anchors_b1.json` (B1) deste diretório. Una por animação e direção e confira 8 quadros em cada direção (o `merge_anchors.py` da rodada A7 faz a união e fica nas evidências).

   **Reprodutibilidade:** o build dos atlas depende das pastas de quadros passadas em `--frames`, que não estão no repositório. Os atlas versionados em `game/art/` são o resultado aprovado e saem idênticos, byte a byte, ao rodar o build com as duas pastas de evidências (em qualquer ordem de `--frames`).

2. Montar os atlas, o manifest e conferir as camadas (as duas pastas de uma vez; cada animação é lida da pasta que a contém, e uma animação presente nas duas é erro):

   ```sh
   npm run art:paperdoll:build -- --frames ~/clareira-evidencias/2026-11-17-character-teste-camadas/A7-blender/frames --frames ~/clareira-evidencias/2026-11-19-character-animacoes/B1-blender/frames
   # ou: node scripts/build-paperdoll-atlases.mjs --frames <A7> --frames <B1> --out game/art/avatar-frames/character-paperdoll-v1
   ```

   `--anchors` também pode se repetir; sem ele valem `mao_anchors.json` e `mao_anchors_b1.json`. O script `art:paperdoll:build` não tem caminho fixo: sem `--frames` falha com mensagem clara. O build (30 s, Node puro, sem dependências) falha se algum quadro não for 96x96, se houver alfa parcial, se existir cor fora das rampas do manifest, se uma animação não estiver em nenhuma pasta ou se a soma das camadas diferir da `composta`. Depois de regenerar, `node --test game/character/paperdoll-assets.test.mjs` confere que parado, andar e golpear continuam idênticos (SHA-256 da rodada A7).

## Conferência da soma das camadas

Resultado da última execução: somando as camadas na ordem de desenho acima, o resultado é igual à `composta` nos 736 quadros (12 animações x 8 direções: 4 quadros no parado e 8 nas outras 11), com **diferença de 0 pixels**. A ordem fixa já basta; não foi preciso particionar os pixels por visibilidade. O resultado também fica em `verification` no manifest e é refeito por `game/character/paperdoll-assets.test.mjs` a partir dos atlas versionados (`reference/<anim>-composta.png`).

## Saída

`game/art/avatar-frames/character-paperdoll-v1/`: `manifest.json`, `atlases/<anim>/<camada>.png` (parado 384x768; as outras 11 animações 768x768; linhas = 8 direções, colunas = quadros; camadas vazias não geram arquivo; as animações novas têm só corpo, calca_botas, tunica e gorro) e `reference/<anim>-composta.png`. No manifest cada animação traz `frameCount`, `frameDurationMs`, `loop` e, nas poses que terminam estáveis (`sentar_chao`, `sentar_cadeira`, `agachar`), `holdFinalFrame`. Memória decodificada: 4,5 MiB o parado, 9 MiB cada animação de 8 quadros e 13,5 MiB o golpear (108 MiB tudo junto); o renderizador mantém no máximo 54 MiB de atlas (parado e andar fixos, o resto em LRU por animação). O renderizador está em `game/character/` (ainda não ligado ao `game/main.js`).
