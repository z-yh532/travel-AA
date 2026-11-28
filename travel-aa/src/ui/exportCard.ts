import { formatMinor } from '../domain/money';

export interface CardLine {
  name: string;
  netMinor: number;
}

export interface CardTransfer {
  from: string;
  to: string;
  amountMinor: number;
}

export interface CardModel {
  title: string;
  subtitle: string;
  currency: string;
  lines: CardLine[];
  transfers: CardTransfer[];
  totalMinor: number;
}

const LIGHT = {
  bg: '#fbf7ee',
  ink: '#14231d',
  soft: '#4c5f56',
  faint: '#7b8b82',
  line: '#ddd5c3',
  head1: '#145243',
  head2: '#081713',
  headInk: '#f3efe3',
  credit: '#128a5e',
  debit: '#d0402f',
  amber: '#f2a93b',
  acid: '#2fd08a',
};

const DARK = {
  bg: '#10201b',
  ink: '#e9f2ea',
  soft: '#a9bdb1',
  faint: '#7d9187',
  line: '#24382e',
  head1: '#145243',
  head2: '#081713',
  headInk: '#eafff4',
  credit: '#46e0a0',
  debit: '#ff8a76',
  amber: '#f2a93b',
  acid: '#2fd08a',
};

export function drawSettlementCard(model: CardModel, theme: 'paper' | 'ink'): HTMLCanvasElement {
  const palette = theme === 'ink' ? DARK : LIGHT;
  const width = 1080;
  const pad = 72;
  const lineH = 62;
  const headerH = 250;
  const netsH = model.lines.length * lineH + 96;
  const transfersH = Math.max(1, model.transfers.length) * lineH + 130;
  const footerH = 190;
  const height = headerH + netsH + transfersH + footerH;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(scale, scale);

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const head = ctx.createLinearGradient(0, 0, width, headerH);
  head.addColorStop(0, palette.head1);
  head.addColorStop(1, palette.head2);
  ctx.fillStyle = head;
  ctx.fillRect(0, 0, width, headerH);

  const glow = ctx.createRadialGradient(width * 0.86, 0, 20, width * 0.86, 0, 460);
  glow.addColorStop(0, 'rgba(242,169,59,0.55)');
  glow.addColorStop(1, 'rgba(242,169,59,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, headerH);

  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 14]);
  ctx.beginPath();
  ctx.moveTo(-20, headerH - 46);
  ctx.bezierCurveTo(width * 0.3, headerH - 46, width * 0.42, 60, width * 0.72, 60);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = palette.acid;
  ctx.beginPath();
  ctx.arc(width * 0.72, 60, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.headInk;
  ctx.font = '700 30px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('旅行AA清账 · 结算清单', pad, 92);
  ctx.font = '800 62px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(model.title, pad, 168);
  ctx.font = '500 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = 'rgba(243,239,227,0.82)';
  ctx.fillText(model.subtitle, pad, 214);

  let y = headerH + 74;
  ctx.fillStyle = palette.faint;
  ctx.font = '700 26px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('净额（+ 别人欠我 / − 我欠别人）', pad, y);
  y += 46;

  for (const line of model.lines) {
    ctx.fillStyle = palette.ink;
    ctx.font = '650 32px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(line.name, pad, y);
    const text = `${line.netMinor > 0 ? '+' : ''}${formatMinor(line.netMinor, model.currency)}`;
    ctx.fillStyle = line.netMinor >= 0 ? palette.credit : palette.debit;
    ctx.font = '800 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(text, width - pad, y);
    ctx.textAlign = 'left';
    y += lineH;
  }

  y += 26;
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 62;

  ctx.fillStyle = palette.faint;
  ctx.font = '700 26px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`转账方案 · ${model.transfers.length} 笔`, pad, y);
  y += 52;

  if (model.transfers.length === 0) {
    ctx.fillStyle = palette.credit;
    ctx.font = '700 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('已结清，无需转账', pad, y);
    y += lineH;
  } else {
    model.transfers.forEach((transfer, index) => {
      ctx.fillStyle = palette.head1;
      ctx.beginPath();
      ctx.roundRect(pad, y - 34, 46, 46, 12);
      ctx.fill();
      ctx.fillStyle = palette.headInk;
      ctx.font = '800 26px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(index + 1), pad + 23, y - 2);
      ctx.textAlign = 'left';

      ctx.fillStyle = palette.ink;
      ctx.font = '650 32px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${transfer.from}  →  ${transfer.to}`, pad + 70, y);
      ctx.fillStyle = palette.ink;
      ctx.font = '800 34px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(formatMinor(transfer.amountMinor, model.currency), width - pad, y);
      ctx.textAlign = 'left';
      y += lineH;
    });
  }

  y += 34;
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();
  y += 62;
  ctx.fillStyle = palette.ink;
  ctx.font = '800 36px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`共需转出 ${formatMinor(model.totalMinor, model.currency)}`, pad, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.amber;
  ctx.fillText(`转这 ${model.transfers.length} 笔就全清了`, width - pad, y);
  ctx.textAlign = 'left';
  y += 52;
  ctx.fillStyle = palette.faint;
  ctx.font = '500 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('由「旅行AA清账」生成 · 净额合计为 0 · 债务已简化', pad, y);

  return canvas;
}

export function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, 'image/png');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
