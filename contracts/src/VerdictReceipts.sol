// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract VerdictReceipts {
    // Same 0 and 1 as the old bool (fail, pass), so existing encoders stay valid.
    uint8 public constant FAIL = 0;
    uint8 public constant PASS = 1;
    uint8 public constant CANCELLED_BY_AGENT = 2;

    struct Entry {
        string paymentId;
        uint8 verdict;
        bytes32 digest;
        // sha256 of the AI decision behind the verdict; zero when no AI decision was made.
        bytes32 decisionHash;
    }

    address public immutable writer;
    mapping(bytes32 id => bytes32 digest) public digestOf;
    mapping(bytes32 id => bytes32 hash) public decisionOf;
    mapping(bytes32 id => uint8 verdict) public verdictOf;

    event Receipt(bytes32 indexed id, string paymentId, uint8 verdict, bytes32 digest, bytes32 decisionHash);

    error NotWriter();
    error EmptyDigest();
    error InvalidVerdict(uint8 verdict);
    error AlreadyRecorded(bytes32 id);

    constructor() {
        writer = msg.sender;
    }

    // Skips ids already recorded, so a retried batch neither reverts nor rewrites history.
    function record(Entry[] calldata entries) external returns (uint256 added) {
        if (msg.sender != writer) revert NotWriter();
        for (uint256 i; i < entries.length; ++i) {
            if (digestOf[keccak256(bytes(entries[i].paymentId))] != bytes32(0)) continue;
            _store(entries[i]);
            ++added;
        }
    }

    // Strict form of record: a second receipt for the same escrow id reverts instead of being skipped.
    function recordOne(Entry calldata e) external {
        if (msg.sender != writer) revert NotWriter();
        bytes32 id = keccak256(bytes(e.paymentId));
        if (digestOf[id] != bytes32(0)) revert AlreadyRecorded(id);
        _store(e);
    }

    // One call for a verifier, so a read costs a single request. Digest zero means no receipt.
    function receiptOf(bytes32 id) external view returns (bytes32 digest, bytes32 decisionHash, uint8 verdict) {
        return (digestOf[id], decisionOf[id], verdictOf[id]);
    }

    function _store(Entry calldata e) private {
        if (e.digest == bytes32(0)) revert EmptyDigest();
        if (e.verdict > CANCELLED_BY_AGENT) revert InvalidVerdict(e.verdict);
        bytes32 id = keccak256(bytes(e.paymentId));
        digestOf[id] = e.digest;
        decisionOf[id] = e.decisionHash;
        verdictOf[id] = e.verdict;
        emit Receipt(id, e.paymentId, e.verdict, e.digest, e.decisionHash);
    }
}
