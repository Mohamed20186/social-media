"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const config_service_1 = require("./config/config.service");
const server_1 = __importDefault(require("./server"));
require("./config/config.service");
const connection_1 = __importDefault(require("./database/connection"));
const runServer = async () => {
    await (0, connection_1.default)().then(() => {
        server_1.default.listen(config_service_1.PORT, () => {
            console.info(`Server running on port :: ${config_service_1.PORT}`);
        });
    });
};
runServer();
//# sourceMappingURL=main.js.map