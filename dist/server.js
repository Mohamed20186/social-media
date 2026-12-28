"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const node_path_1 = require("node:path");
const routers = __importStar(require("./module/index"));
const common_1 = require("./common");
const language_middleware_1 = require("./common/middleware/language.middleware");
const config_1 = require("./config");
const app = (0, express_1.default)();
app.use((req, res, next) => {
    const requestOrigin = req.headers.origin;
    const isLocalDevOrigin = typeof requestOrigin === "string" &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestOrigin);
    if (requestOrigin &&
        (config_1.ORIGIN.includes(requestOrigin) ||
            (process.env.NODE_ENV !== "production" && isLocalDevOrigin))) {
        res.setHeader("Access-Control-Allow-Origin", requestOrigin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,Accept-Language");
    }
    if (req.method === "OPTIONS") {
        res.sendStatus(204);
        return;
    }
    next();
});
app.use(express_1.default.json());
app.use(language_middleware_1.languageMiddleware);
app.use(express_1.default.static((0, node_path_1.resolve)(process.cwd(), "public")));
app.use("/uploads", (req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
}, express_1.default.static(config_1.UPLOAD_DIR));
app.get("/health", (req, res, next) => {
    throw new common_1.AppException("errors:not_found", 500, {});
    res.status(200).json({
        status: 200,
        success: "true",
        message: " welcom to social-media API"
    });
});
app.use("/auth", routers.authenticationRouter);
app.use("/user", routers.userRouter);
app.use("/post", routers.postRouter);
app.use("/notification", routers.notificationRouter);
app.use("/reaction", routers.reactionRouter);
app.use("/comment", routers.commentRouter);
app.use("/story", routers.storyRouter);
app.use(common_1.errorHandlerMiddleware);
exports.default = app;
//# sourceMappingURL=server.js.map