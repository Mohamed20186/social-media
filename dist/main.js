"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const server_1 = __importDefault(require("./server"));
const runServer = () => {
    server_1.default.listen(3000, () => {
        console.info("Server running on port :: 3000");
    });
};
runServer();
//# sourceMappingURL=main.js.map