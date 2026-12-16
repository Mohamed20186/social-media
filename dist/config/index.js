"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.i18next = exports.TOKEN_ALGORITHM = exports.REFRESH_EXPIRES_IN = exports.REDIS_URI = exports.PORT = exports.ORIGIN = exports.JWT_REFRESH_USER_SECRET = exports.JWT_REFRESH_ADMIN_SECRET = exports.JWT_ACCESS_USER_SECRET = exports.JWT_ACCESS_ADMIN_SECRET = exports.ENC_KEY = exports.EMAIL_USER = exports.EMAIL_PASS = exports.DB_URL = exports.BCRYPT_SALT_ROUNDS = exports.ALGORITHM = exports.ACCESS_EXPIRES_IN = void 0;
var config_service_1 = require("./config.service");
Object.defineProperty(exports, "ACCESS_EXPIRES_IN", { enumerable: true, get: function () { return config_service_1.ACCESS_EXPIRES_IN; } });
Object.defineProperty(exports, "ALGORITHM", { enumerable: true, get: function () { return config_service_1.ALGORITHM; } });
Object.defineProperty(exports, "BCRYPT_SALT_ROUNDS", { enumerable: true, get: function () { return config_service_1.BCRYPT_SALT_ROUNDS; } });
Object.defineProperty(exports, "DB_URL", { enumerable: true, get: function () { return config_service_1.DB_URL; } });
Object.defineProperty(exports, "EMAIL_PASS", { enumerable: true, get: function () { return config_service_1.EMAIL_PASS; } });
Object.defineProperty(exports, "EMAIL_USER", { enumerable: true, get: function () { return config_service_1.EMAIL_USER; } });
Object.defineProperty(exports, "ENC_KEY", { enumerable: true, get: function () { return config_service_1.ENC_KEY; } });
Object.defineProperty(exports, "JWT_ACCESS_ADMIN_SECRET", { enumerable: true, get: function () { return config_service_1.JWT_ACCESS_ADMIN_SECRET; } });
Object.defineProperty(exports, "JWT_ACCESS_USER_SECRET", { enumerable: true, get: function () { return config_service_1.JWT_ACCESS_USER_SECRET; } });
Object.defineProperty(exports, "JWT_REFRESH_ADMIN_SECRET", { enumerable: true, get: function () { return config_service_1.JWT_REFRESH_ADMIN_SECRET; } });
Object.defineProperty(exports, "JWT_REFRESH_USER_SECRET", { enumerable: true, get: function () { return config_service_1.JWT_REFRESH_USER_SECRET; } });
Object.defineProperty(exports, "ORIGIN", { enumerable: true, get: function () { return config_service_1.ORIGIN; } });
Object.defineProperty(exports, "PORT", { enumerable: true, get: function () { return config_service_1.PORT; } });
Object.defineProperty(exports, "REDIS_URI", { enumerable: true, get: function () { return config_service_1.REDIS_URI; } });
Object.defineProperty(exports, "REFRESH_EXPIRES_IN", { enumerable: true, get: function () { return config_service_1.REFRESH_EXPIRES_IN; } });
Object.defineProperty(exports, "TOKEN_ALGORITHM", { enumerable: true, get: function () { return config_service_1.TOKEN_ALGORITHM; } });
var i18n_1 = require("./i18n");
Object.defineProperty(exports, "i18next", { enumerable: true, get: function () { return __importDefault(i18n_1).default; } });
//# sourceMappingURL=index.js.map