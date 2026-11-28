import type { SettlementResult } from './settlement';

export interface SettlementCardInput {
  groupName: string;
  baseCurrency: string;
  names: Record<string, string>;
  result: SettlementResult;
  format: (minor: number) => string;
}

function nameOf(names: Record<string, string>, personId: string): string {
  return names[personId] ?? personId;
}

export function buildSettlementText(input: SettlementCardInput): string {
  const { groupName, names, result, format } = input;
  const lines: string[] = [`【${groupName}】AA 结算清单`, ''];

  lines.push('净额（+ 别人欠我 / - 我欠别人）');
  for (const net of result.nets) {
    const sign = net.netMinor > 0 ? '+' : net.netMinor < 0 ? '-' : '±';
    lines.push(`  ${sign} ${nameOf(names, net.personId)} ${format(Math.abs(net.netMinor))}`);
  }

  lines.push('');
  lines.push(`转账方案（${result.transfers.length} 笔，共 ${format(result.movedMinor)}）`);
  if (result.transfers.length === 0) {
    lines.push('  已结清，无需转账');
  } else {
    result.transfers.forEach((transfer, index) => {
      lines.push(
        `  ${index + 1}. ${nameOf(names, transfer.fromId)} → ${nameOf(names, transfer.toId)} ${format(transfer.amountMinor)}`,
      );
    });
    lines.push('');
    lines.push(`转这 ${result.transfers.length} 笔就全清了。`);
  }

  return lines.join('\n');
}
