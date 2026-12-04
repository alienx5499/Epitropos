// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VerdictReceipts} from "../src/VerdictReceipts.sol";

// Calls record from an address that is not the writer.
contract Stranger {
    function tryRecord(VerdictReceipts r, VerdictReceipts.Entry[] calldata entries) external {
        r.record(entries);
    }
}

contract VerdictReceiptsTest {
    VerdictReceipts internal receipts;

    function setUp() public {
        receipts = new VerdictReceipts();
    }

    function entry(string memory id, bool pass, bytes32 digest) internal pure returns (VerdictReceipts.Entry memory) {
        return VerdictReceipts.Entry({paymentId: id, pass: pass, digest: digest});
    }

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
}
