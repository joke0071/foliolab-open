const address = /^0x[0-9a-f]{40}$/;

export function specialChainHistory(position) {
  const wallet = position?.wallet;
  if (!wallet?.enabled || wallet.decimals !== 18 || !address.test(wallet.address?.toLowerCase())) return null;
  if (wallet.chain === 'sonic-stake' || (wallet.chain === 'evm' && Number(wallet.chainId) === 146)) return 'sonic';
  if (wallet.chain === 'evm' && Number(wallet.chainId) === 43114) return 'avalanche';
  return null;
}

export async function previewSpecialChainHistory(position, packet) {
  const kind = specialChainHistory(position);
  if (!kind || packet?.version !== 1 || packet.kind !== kind || !packet.evidence) {
    return {status: 'unsupported-package'};
  }
  const wallet = position.wallet;
  const owner = wallet.address.toLowerCase();
  const evidence = packet.evidence;
  if (kind === 'avalanche') {
    if (evidence.scope?.cOwnerId !== owner.slice(2)) return {status: 'wallet-mismatch'};
    if(evidence.kind==='p-delegation'){
      const {previewDelegation}=await import('./avalanche-delegation-evidence.js');
      return previewDelegation(evidence);
    }
    const {reconcileAvalancheAtomicTransfer} = await import('./avalanche-atomic-evidence.js');
    const result = await reconcileAvalancheAtomicTransfer(evidence);
    if (result.status !== 'matched') return {status: result.status};
    return {status: 'matched', kind, transfer: result.transfer, balancesMatched: result.balancesMatched,
      pAddress: evidence.scope.pAddress,
      blocks: [result.transfer.sourceChainId, result.transfer.destinationChainId].map(id => evidence.anchors[id].blockHeight)};
  }

  if (evidence.delegator !== owner ||
      (wallet.chain === 'sonic-stake' && wallet.contract !== evidence.validatorId)) return {status: 'wallet-mismatch'};
  const receipts = {};
  const pending = Boolean(evidence.anchors?.pending);
  if(pending && evidence.receipts?.withdrawal) return {status:'open'};
  for (const role of pending ? ['request'] : ['request', 'withdrawal']) {
    const receipt = evidence.receipts?.[role];
    if (!receipt) return {status: 'missing-sonic-receipt'};
    const payer = typeof receipt.from === 'string' ? receipt.from.toLowerCase() : '';
    if (!address.test(payer) || (!pending && payer === owner) || payer === '0x' + '0'.repeat(40)) {
      return {status: 'unproven-fee'};
    }
    receipts[role] = {...receipt, payerIsDelegator: payer===owner};
  }
  try {
    const {replaySonicWithdrawal,inspectPendingSonic,sonicBalances} = await import('./sonic-withdrawal-history.js');
    if(pending) return {status:'matched',kind,...inspectPendingSonic({...evidence,receipts})};
    const history = replaySonicWithdrawal({...evidence, receipts});
    const closing = history.checkpoints.at(-1);
    return {status: 'matched', kind, locator: history.locator, withdrawalTxid: receipts.withdrawal.transactionHash,
      balances:sonicBalances(evidence,evidence.anchors.withdrawn),receiptFees:history.receiptFees,
      payment: closing.payment, date:closing.timestamp.slice(0,10), block: closing.blockHeight, gaps: history.coverage.unknownRanges};
  } catch (error) {
    return {status: 'open', detail: error.message.startsWith('Sonic-') ? error.message : null};
  }
}
