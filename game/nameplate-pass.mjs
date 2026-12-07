// Etiquetas de nome: quem está sentado no quarto fica atrás de camadas de móvel (encosto, sofá) que o desenho
// ordenado cobriria por cima. Só esse caso vai para um passe tardio, depois de todos os móveis; jogador em pé e
// o mundo aberto mantêm a etiqueta junto do avatar, na ordem de profundidade normal.
export function nameplateInLatePass(location, sitting) {
  return location === 'room' && sitting === true;
}

// drawAvatar desenha tudo sob `scaleAround(p, spriteScale)`: a etiqueta é posicionada em px de sprite ao redor do
// ponto p do avatar (deslocamento e fonte são multiplicados por spriteScale). O passe tardio guarda p e a escala
// e refaz EXATAMENTE essa transformação; sem ela a etiqueta sai com 1/spriteScale do tamanho, na altura dos joelhos.
export function deferNameplate(list, { anchor, x, y, name, isSelf, alpha, scale }) {
  list.push({ anchorX: anchor.x, anchorY: anchor.y, x, y, name, isSelf, alpha, scale });
}

// Mesma sequência de scaleAround() de game/main.js: arredonda o ponto, translada, escala e volta.
export function replayNameplate(ctx, plate, drawNameplate) {
  const ax = Math.round(plate.anchorX), ay = Math.round(plate.anchorY);
  ctx.save();
  ctx.globalAlpha = plate.alpha;
  ctx.globalCompositeOperation = 'source-over';
  ctx.translate(ax, ay);
  ctx.scale(plate.scale, plate.scale);
  ctx.translate(-ax, -ay);
  drawNameplate(plate.x, plate.y, plate.name, plate.isSelf);
  ctx.restore();
}
