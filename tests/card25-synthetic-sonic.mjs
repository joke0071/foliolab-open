// Synthetic RPC projections. Only SFC 4.0.5 contract/ABI constants are public protocol values.
export const OWNER = '0x' + 'ab'.repeat(20);
export const SFC = '0xfc00face00000000000000000000000000000000';
const IMPLEMENTATION = '0xf46ab7507088cc9d3f58bb85ae2c36c86103447d';
const RUNTIME = '4dedff7aee0b55c1764a6885d24443e52358583b06aa81cf78673aeae7374290';
const UNDELEGATED = '0xd3bb4e423fbea695d16b982f9f682dc5f35152e5411646a8a5a79a6b02ba8d57';
const WITHDRAWN = '0x94ffd6b85c71b847775c89ef6496b93cee961bdc6ff827fd117f174f06f745ae';
const DELEGATED = '0x9a8f44850296624dadfd9c246d17e47171d35727a181bd090aa14bbbe00238bb';
const wei = 10n ** 18n;
const hex = number => '0x' + number.toString(16);
const padding = value => value.toString(16).padStart(64, '0');
const word = value => '0x' + padding(value);
const abi = (...values) => '0x' + values.map(padding).join('');

export function syntheticSonicWithdrawal({restake = true, principal = 12n * wei + 3n} = {}) {
  const time = 1767225600n, free = 34n * wei + 1n;
  const block = (number, minutes, parent = number - 1) => ({
    number: hex(number), hash: word(number), parentHash: word(parent), timestamp: hex(time + BigInt(minutes) * 60n)
  });
  const req = abi(20, time + 60n, principal), emptyReq = abi(0, 0, 0);
  const anchor = (header, withdrawalRequest, currentEpoch, balance, stakeAtValidator) => ({
    block: header, implementationSlot: word(BigInt(IMPLEMENTATION)), runtimeSHA256: RUNTIME,
    constantsAddress: word(BigInt('0x' + 'bb'.repeat(20))), currentEpoch: word(currentEpoch),
    withdrawalRequest, delegatorBalance: hex(balance), stakeAtValidator: word(stakeAtValidator),
    validatorDeactivation: [word(0), word(0)], withdrawalPeriodTime: word(120), withdrawalPeriodEpochs: word(1),
    redirection: word(0)
  });
  const anchors = {
    beforeRequest: anchor(block(100, 0), emptyReq, 20, free, principal),
    requested: anchor(block(101, 1), req, 20, free, 0),
    beforeWithdrawal: {...anchor(block(105, 5), req, 21, free, 0), destinationStakes: restake ? {2: word(2n * wei)} : {}},
    withdrawn: {...anchor(block(106, 6), emptyReq, 21, restake ? free : free + principal, 0),
      destinationStakes: restake ? {2: word(2n * wei + principal)} : {}}
  };
  const receipt = ({hash, number}, ref) => ({
    blockHash: hash, blockNumber: number, transactionHash: word(ref), transactionIndex: '0x0',
    status: '0x1', from: '0x' + 'ee'.repeat(20), gasUsed: '0x1', effectiveGasPrice: '0x1', logs: []
  });
  const request = receipt(anchors.requested.block, 901);
  const withdrawal = receipt(anchors.withdrawn.block, 902);
  const log = ({blockHash, blockNumber, transactionHash, transactionIndex}, logIndex, topics, data) => ({
    address: SFC, blockHash, blockNumber, transactionHash, transactionIndex, logIndex: hex(logIndex),
    topics, data, removed: false
  });
  const identity = [word(BigInt(OWNER)), word(1), word(9)];
  request.logs.push(log(request, 0, [UNDELEGATED, ...identity], word(principal)));
  withdrawal.logs.push(log(withdrawal, 0, [WITHDRAWN, ...identity], abi(principal, 0)));
  const trace = [{callType: 'call', traceAddress: [0], from: SFC, to: OWNER, input: '0x', value: hex(principal)}];
  if (restake) {
    withdrawal.logs.push(log(withdrawal, 1, [DELEGATED, identity[0], word(2)], word(principal)));
    trace.push({callType: 'call', traceAddress: [1], from: OWNER, to: SFC,
      input: '0x9fa6dd35' + padding(2), value: hex(principal)});
  }
  return {
    chainId: '0x92', decimals: 18, sfc: SFC, delegator: OWNER, validatorId: '1', requestId: '9',
    finalizedReference: block(108, 8), observedAt: '2026-01-01T00:09:00.000Z', anchors,
    receipts: {request, withdrawal}, matchingLifecycleLogs: [request.logs[0], withdrawal.logs[0]].map(
      ({blockHash, transactionHash, logIndex, removed}) => ({blockHash, transactionHash, logIndex, removed})
    ),
    withdrawalTraceValueCallsTouchingDelegator: trace
  };
}
