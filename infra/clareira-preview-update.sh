#!/bin/bash
# Atualiza o checkout do preview (/opt/clareira-main) quando o main do GitHub avança.
# A tela de manutenção fica ligada durante TODA a atualização: download, fast-forward,
# cópia da página e checagem de saúde. Só depois de tudo pronto o jogo volta.
# Só faz fast-forward, nunca descarta alterações, não instala dependências e não atualiza se as dependências mudaram
# (mudar só os scripts do package.json não bloqueia).
set -u
N=/opt/clareira-main
G="git -c safe.directory=$N -C $N"
LOG=/var/log/clareira-preview-update.log
M=/usr/local/share/clareira-maintenance
exec 9>/run/clareira-preview-update.lock
flock -n 9 || exit 0
log(){ echo "$(date -Is) $*" >> "$LOG"; }
health(){ curl -fs -m 5 http://127.0.0.1:8100/health >/dev/null && curl -fs -m 5 http://127.0.0.1:8099/health >/dev/null; }
game_on(){ systemctl stop clareira-preview-maintenance; systemctl start clareira-dev-preview-page clareira-dev-preview-room; }
maint_on(){ systemctl stop clareira-dev-preview-page clareira-dev-preview-room; systemctl start clareira-preview-maintenance; }

# Só dependências bloqueiam a atualização. Mudar `scripts`, nome, versão etc. em package.json não exige npm install.
# Bloqueia se o package-lock.json mudou, se qualquer campo de dependências mudou, ou se não deu para comparar (lado seguro).
deps_fields(){ $G show "$1:package.json" 2>/dev/null | node -e 'let t="";process.stdin.on("data",c=>t+=c).on("end",()=>{try{const p=JSON.parse(t);const o={};for(const k of ["dependencies","devDependencies","optionalDependencies","peerDependencies","overrides","engines"])if(p[k]!==undefined)o[k]=p[k];process.stdout.write(JSON.stringify(o))}catch{process.exit(2)}})'; }
deps_changed(){
  $G diff --quiet "$1" "$2" -- package-lock.json || return 0
  local a b
  a=$(deps_fields "$1") || return 0
  b=$(deps_fields "$2") || return 0
  [ "$a" != "$b" ]
}

# 1) Só consulta o GitHub (sem baixar nada) para saber se há atualização.
LOCAL=$($G rev-parse HEAD)
REMOTE=$(git -c safe.directory=$N -C $N ls-remote origin refs/heads/main 2>/dev/null | cut -f1)
if [ -z "$REMOTE" ]; then log "não consegui consultar o GitHub; nada mudou"; exit 0; fi
if [ "$LOCAL" = "$REMOTE" ] && [ -z "${FORCE_CYCLE:-}" ]; then exit 0; fi
if [ -n "$($G status --short | grep -v "^?? node_modules$")" ]; then log "checkout com alterações locais; não atualizei ($LOCAL -> $REMOTE)"; exit 0; fi

# 2) Há atualização: a manutenção liga ANTES de baixar qualquer coisa.
log "atualização $LOCAL -> $REMOTE: manutenção ligada"
maint_on

# 3) Tudo abaixo acontece com a manutenção no ar.
abort(){ log "$1; manutenção desligada sem atualizar"; game_on; exit 0; }
$G fetch -q origin main || abort "fetch falhou"
TARGET=$($G rev-parse origin/main)
if deps_changed "$LOCAL" "$TARGET"; then abort "dependências mudaram; atualização manual necessária ($LOCAL -> $TARGET)"; fi
if ! $G merge --ff-only -q origin/main; then abort "não é fast-forward ($LOCAL -> $TARGET)"; fi
if [ -d "$N/infra/manutencao" ]; then
  mkdir -p "$M/assets" && cp "$N/infra/manutencao/index.html" "$M/index.html.new" && mv "$M/index.html.new" "$M/index.html" && cp -r "$N/infra/manutencao/assets/." "$M/assets/" && log "página de manutenção atualizada do main"
fi
NEW=$($G rev-parse --short HEAD)

# 4) Só agora o jogo volta; se a saúde falhar, a manutenção continua no ar.
game_on
sleep 5
if health; then
  log "atualizado para $NEW; saúde ok; manutenção desligada"
else
  maint_on
  log "atualizado para $NEW; SAÚDE FALHOU; manutenção mantida para não expor erro"
fi
