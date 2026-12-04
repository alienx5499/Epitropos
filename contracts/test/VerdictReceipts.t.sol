// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VerdictReceipts} from "../src/VerdictReceipts.sol";

// The one cheatcode used, declared here because the project carries no test library.
interface Vm {
    function expectEmit(bool, bool, bool, bool, address) external;
}

// Calls record from an address that is not the writer.
contract Stranger {
    function tryRecord(VerdictReceipts r, VerdictReceipts.Entry[] calldata entries) external {
        r.record(entries);
    }

    function tryRecordOne(VerdictReceipts r, VerdictReceipts.Entry calldata e) external {
        r.recordOne(e);
    }
}

contract VerdictReceiptsTest {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    VerdictReceipts internal receipts;

    function setUp() public {
        receipts = new VerdictReceipts();
    }

    function entry(string memory id, bool pass, bytes32 digest) internal pure returns (VerdictReceipts.Entry memory) {
        return entryWith(id, pass ? 1 : 0, digest, bytes32(0));
    }

    function entryWith(string memory id, uint8 verdict, bytes32 digest, bytes32 decisionHash)
        internal
        pure
        returns (VerdictReceipts.Entry memory)
    {
        return VerdictReceipts.Entry({paymentId: id, verdict: verdict, digest: digest, decisionHash: decisionHash});
    }

    event Receipt(bytes32 indexed id, string paymentId, uint8 verdict, bytes32 digest, bytes32 decisionHash);

    function one(VerdictReceipts.Entry memory e) internal pure returns (VerdictReceipts.Entry[] memory batch) {
        batch = new VerdictReceipts.Entry[](1);
        batch[0] = e;
    }

    function digestFor(string memory id) internal view returns (bytes32) {
        return receipts.digestOf(keccak256(bytes(id)));
    }

    function toDecimal(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        bytes memory b;
        for (; v > 0; v /= 10) {
            b = abi.encodePacked(bytes1(uint8(48 + (v % 10))), b);
        }
        return string(b);
    }

    function testRecordsTwoEntries() public {
        VerdictReceipts.Entry[] memory batch = new VerdictReceipts.Entry[](2);
        batch[0] = entry("0.0.1@1.1", true, bytes32(uint256(1)));
        batch[1] = entry("0.0.1@1.2", false, bytes32(uint256(2)));
        require(receipts.record(batch) == 2, "added");
        require(digestFor("0.0.1@1.1") == bytes32(uint256(1)), "first digest");
        require(digestFor("0.0.1@1.2") == bytes32(uint256(2)), "second digest");
    }

    function testRepeatKeepsFirstDigest() public {
        receipts.record(one(entry("0.0.1@1.1", true, bytes32(uint256(1)))));
        require(receipts.record(one(entry("0.0.1@1.1", false, bytes32(uint256(9))))) == 0, "added");
        require(digestFor("0.0.1@1.1") == bytes32(uint256(1)), "digest kept");
    }

    function testMixedBatchAddsOnlyNew() public {
        receipts.record(one(entry("0.0.1@1.1", true, bytes32(uint256(1)))));
        VerdictReceipts.Entry[] memory batch = new VerdictReceipts.Entry[](2);
        batch[0] = entry("0.0.1@1.1", true, bytes32(uint256(1)));
        batch[1] = entry("0.0.1@1.2", false, bytes32(uint256(2)));
        require(receipts.record(batch) == 1, "added");
    }

    function testOnlyWriterMayRecord() public {
        Stranger s = new Stranger();
        try s.tryRecord(receipts, one(entry("0.0.1@1.1", true, bytes32(uint256(1))))) {
            revert("stranger recorded");
        } catch (bytes memory reason) {
            require(bytes4(reason) == VerdictReceipts.NotWriter.selector, "wrong error");
        }
    }

    function testZeroDigestReverts() public {
        try receipts.record(one(entry("0.0.1@1.1", true, bytes32(0)))) {
            revert("zero digest recorded");
        } catch (bytes memory reason) {
            require(bytes4(reason) == VerdictReceipts.EmptyDigest.selector, "wrong error");
        }
    }

    function testTenEntryBatchFitsGasCap() public {
        VerdictReceipts.Entry[] memory batch = new VerdictReceipts.Entry[](10);
        for (uint256 i; i < 10; ++i) {
            string memory id = string.concat("0.0.123@1796210730.", toDecimal(i));
            batch[i] = entry(id, i % 2 == 0, bytes32(i + 1));
        }
        uint256 before = gasleft();
        receipts.record(batch);
        require(before - gasleft() < 500_000, "batch too costly");
    }

    function testDecisionHashAndVerdictStored() public {
        bytes32 h = bytes32(uint256(0xabc));
        receipts.record(one(entryWith("0.0.1@1.1", 2, bytes32(uint256(1)), h)));
        bytes32 id = keccak256(bytes("0.0.1@1.1"));
        require(receipts.decisionOf(id) == h, "decision hash");
        require(receipts.verdictOf(id) == 2, "cancelled verdict");
    }

    function testReceiptOfReturnsEverythingInOneRead() public {
        bytes32 h = bytes32(uint256(0xabc));
        receipts.record(one(entryWith("0.0.1@1.1", 2, bytes32(uint256(1)), h)));
        (bytes32 d, bytes32 dh, uint8 v) = receipts.receiptOf(keccak256(bytes("0.0.1@1.1")));
        require(d == bytes32(uint256(1)) && dh == h && v == 2, "receiptOf");
        (d,,) = receipts.receiptOf(keccak256(bytes("unknown")));
        require(d == bytes32(0), "unknown id has no digest");
    }

    function testNoAiDecisionStoresZeroHash() public {
        receipts.record(one(entry("0.0.1@1.1", true, bytes32(uint256(1)))));
        require(receipts.decisionOf(keccak256(bytes("0.0.1@1.1"))) == bytes32(0), "zero hash");
    }

    function testReceiptEventCarriesDecisionHash() public {
        bytes32 h = bytes32(uint256(0xabc));
        bytes32 id = keccak256(bytes("0.0.1@1.1"));
        vm.expectEmit(true, false, false, true, address(receipts));
        emit Receipt(id, "0.0.1@1.1", 1, bytes32(uint256(1)), h);
        receipts.record(one(entryWith("0.0.1@1.1", 1, bytes32(uint256(1)), h)));
    }

    function testRecordOneAllowsFirstReceipt() public {
        receipts.recordOne(entry("0.0.1@1.1", true, bytes32(uint256(1))));
        require(digestFor("0.0.1@1.1") == bytes32(uint256(1)), "digest");
    }

    function testRecordOneRejectsDuplicateWithAlreadyRecorded() public {
        receipts.recordOne(entry("0.0.1@1.1", true, bytes32(uint256(1))));
        bytes32 id = keccak256(bytes("0.0.1@1.1"));
        try receipts.recordOne(entry("0.0.1@1.1", false, bytes32(uint256(9)))) {
            revert("duplicate recorded");
        } catch (bytes memory reason) {
            require(
                keccak256(reason) == keccak256(abi.encodeWithSelector(VerdictReceipts.AlreadyRecorded.selector, id)),
                "wrong error"
            );
        }
        require(digestFor("0.0.1@1.1") == bytes32(uint256(1)), "digest kept");
    }

    function testRecordOneRejectsStranger() public {
        Stranger s = new Stranger();
        try s.tryRecordOne(receipts, entry("0.0.1@1.1", true, bytes32(uint256(1)))) {
            revert("stranger recorded");
        } catch (bytes memory reason) {
            require(bytes4(reason) == VerdictReceipts.NotWriter.selector, "wrong error");
        }
    }

    function testUnknownVerdictReverts() public {
        try receipts.record(one(entryWith("0.0.1@1.1", 3, bytes32(uint256(1)), bytes32(0)))) {
            revert("bad verdict recorded");
        } catch (bytes memory reason) {
            require(bytes4(reason) == VerdictReceipts.InvalidVerdict.selector, "wrong error");
        }
    }
}
