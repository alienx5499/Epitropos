// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract VerdictReceipts {
    struct Entry {
        string paymentId;
        bool pass;
        bytes32 digest;
    }

    address public immutable writer;
    mapping(bytes32 id => bytes32 digest) public digestOf;

    event Receipt(bytes32 indexed id, string paymentId, bool pass, bytes32 digest);

    error NotWriter();
    error EmptyDigest();

    constructor() {
        writer = msg.sender;
    }

    // Skips ids already recorded, so a retried batch neither reverts nor rewrites history.
    function record(Entry[] calldata entries) external returns (uint256 added) {
        if (msg.sender != writer) revert NotWriter();
        for (uint256 i; i < entries.length; ++i) {
            Entry calldata e = entries[i];
            if (e.digest == bytes32(0)) revert EmptyDigest();
            bytes32 id = keccak256(bytes(e.paymentId));
            if (digestOf[id] != bytes32(0)) continue;
            digestOf[id] = e.digest;
            emit Receipt(id, e.paymentId, e.pass, e.digest);
            ++added;
        }
    }
}
