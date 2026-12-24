require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("@nomicfoundation/hardhat-verify");
require("solidity-coverage");
const {subtask}=require("hardhat/config");
const {TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD}=require("hardhat/builtin-tasks/task-names");
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD).setAction(async({solcVersion},hre,runSuper)=>solcVersion==="0.8.24"?{compilerPath:require.resolve("solc/soljson.js"),isSolcJs:true,version:solcVersion,longVersion:require("solc").version()}:runSuper());
const { SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY, ETHERSCAN_API_KEY } = process.env;
module.exports = {
 solidity: { version: "0.8.24", settings: { optimizer: {enabled:true,runs:200} } },
 networks: {
  hardhat: { chainId: 31337 },
  localhost: { url: "http://127.0.0.1:8545" },
  ...(SEPOLIA_RPC_URL && DEPLOYER_PRIVATE_KEY ? {sepolia:{url:SEPOLIA_RPC_URL,accounts:[DEPLOYER_PRIVATE_KEY]}} : {})
 },
 etherscan: {apiKey: ETHERSCAN_API_KEY || ""},
 mocha: {timeout: 60000}
};
