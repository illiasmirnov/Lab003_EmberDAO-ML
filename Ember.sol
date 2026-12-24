// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Evidence registry for content-addressed off-chain documents
contract EvidenceRegistry {
    error Forbidden(); error InvalidHash(); error AlreadyRegistered();
    mapping(bytes32 => address) public owners;
    event EvidenceAdded(bytes32 indexed digest, address indexed owner);
    /// @notice Register a nonzero unique digest under the sender's address.
    function register(bytes32 digest) external {
        if (digest == bytes32(0)) revert InvalidHash();
        if (owners[digest] != address(0)) revert AlreadyRegistered();
        owners[digest] = msg.sender;
        emit EvidenceAdded(digest, msg.sender);
    }
    /// @notice Check whether a digest has been registered.
    function exists(bytes32 digest) external view returns (bool) { return owners[digest] != address(0); }
}

/// @title Registry of the authorized ML oracle
contract OracleRegistry {
    error Forbidden(); error InvalidAddress(); error Unchanged();
    address public immutable admin;
    address public oracle;
    event OracleChanged(address indexed previousOracle, address indexed newOracle);
    /// @notice Set the initial oracle; deployer is administrator.
    constructor(address initial) {
        if (initial == address(0)) revert InvalidAddress();
        admin = msg.sender; oracle = initial;
        emit OracleChanged(address(0), initial);
    }
    /// @notice Replace a compromised or retired oracle address.
    function rotate(address next) external {
        if (msg.sender != admin) revert Forbidden();
        if (next == address(0)) revert InvalidAddress();
        if (next == oracle) revert Unchanged();
        address old = oracle; oracle = next;
        emit OracleChanged(old, next);
    }
}

/// @title EmberDAO academic proposal review workflow (no real funds)
contract EmberDAO {
    enum State { Submitted, Reviewed, Approved, Rejected, Executed }
    struct Proposal {
        address author;
        uint64 deadline;
        State state;
        bool recommendation;
        string modelVersion;
        bytes32 evidence;
        bytes32 inputHash;
    }
    error Forbidden(); error Paused(); error InvalidInput(); error InvalidState();
    error Expired(); error UnknownProposal(); error Unchanged();
    address public immutable admin;
    OracleRegistry public immutable oracleRegistry;
    EvidenceRegistry public immutable evidenceRegistry;
    mapping(address => bool) public members;
    mapping(uint256 => Proposal) private proposals;
    uint256 public count;
    bool public paused;
    event MembershipChanged(address indexed member, bool active);
    event PauseChanged(bool active);
    event StateChanged(uint256 indexed id, State state);
    event ProposalCreated(uint256 indexed id, address indexed author, bytes32 evidence, uint64 deadline);
    mapping(bytes32 => bool) public registeredModels;
    event ModelRegistered(bytes32 indexed digest);
    function registerModel(bytes32 digest) external onlyAdmin {
        if (digest == bytes32(0) || registeredModels[digest]) revert InvalidInput();
        registeredModels[digest] = true; emit ModelRegistered(digest);
    }
    function versionDigest(string calldata version) public pure returns (bytes32 digest) {
        bytes memory b = bytes(version); if(b.length != 64) revert InvalidInput();
        uint256 v; for(uint i=0;i<64;i++){uint8 c=uint8(b[i]); if(c>=48 && c<=57) v=(v<<4)|(c-48); else if(c>=97 && c<=102) v=(v<<4)|(c-87); else revert InvalidInput();} return bytes32(v);
    }
    event ModelRecorded(uint256 indexed id, bool recommendation, string version, bytes32 inputHash);

    /// @notice Link evidence and oracle registries.
    constructor(address evidence, address oracle) {
        if (evidence.code.length == 0 || oracle.code.length == 0) revert InvalidInput();
        admin = msg.sender;
        evidenceRegistry = EvidenceRegistry(evidence);
        oracleRegistry = OracleRegistry(oracle);
        members[msg.sender] = true;
        emit MembershipChanged(msg.sender, true);
    }
    modifier onlyAdmin() { if (msg.sender != admin) revert Forbidden(); _; }
    modifier running() { if (paused) revert Paused(); _; }
    /// @notice Enable or disable a member.
    function setMember(address member, bool active) external onlyAdmin {
        if (member == address(0)) revert InvalidInput();
        if (members[member] == active) revert Unchanged();
        members[member] = active; emit MembershipChanged(member, active);
    }
    /// @notice Pause or resume proposal mutations.
    function setPaused(bool active) external onlyAdmin {
        if (paused == active) revert Unchanged();
        paused = active; emit PauseChanged(active);
    }
    /// @notice Submit a proposal linked to the sender's registered evidence.
    function submit(bytes32 evidence, uint64 deadline) external running returns (uint256 id) {
        if (!members[msg.sender]) revert Forbidden();
        if (evidenceRegistry.owners(evidence) != msg.sender || deadline <= block.timestamp) revert InvalidInput();
        id = ++count;
        Proposal storage p = proposals[id];
        p.author = msg.sender; p.deadline = deadline; p.evidence = evidence;
        emit ProposalCreated(id, msg.sender, evidence, deadline);
        emit StateChanged(id, State.Submitted);
    }
    function _get(uint256 id) internal view returns (Proposal storage p) {
        if (id == 0 || id > count) revert UnknownProposal();
        p = proposals[id];
    }
    function _check(Proposal storage p, State expected) internal view {
        if (p.state != expected) revert InvalidState();
        if (block.timestamp > p.deadline) revert Expired();
    }
    /// @notice Record an oracle recommendation with model version and input digest.
    function review(uint256 id, bool recommendation, string calldata version, bytes32 inputHash) external running {
        if (msg.sender != oracleRegistry.oracle()) revert Forbidden();
        Proposal storage p = _get(id); _check(p, State.Submitted);
        if (!registeredModels[versionDigest(version)] || inputHash != p.evidence) revert InvalidInput();
        p.recommendation = recommendation; p.modelVersion = version; p.inputHash = inputHash;
        p.state = State.Reviewed;
        emit ModelRecorded(id, recommendation, version, inputHash);
        emit StateChanged(id, State.Reviewed);
    }
    /// @notice Record the administrator's final decision after ML review.
    function decide(uint256 id, bool approved) external onlyAdmin running {
        Proposal storage p = _get(id); _check(p, State.Reviewed);
        p.state = approved ? State.Approved : State.Rejected;
        emit StateChanged(id, p.state);
    }
    /// @notice Mark an approved proposal executed; no assets are transferred.
    function execute(uint256 id) external onlyAdmin running {
        Proposal storage p = _get(id); _check(p, State.Approved);
        p.state = State.Executed;
        emit StateChanged(id, State.Executed);
    }
    /// @notice Fetch the audit trail of a proposal.
    function get(uint256 id) external view returns (Proposal memory) { return _get(id); }
}
