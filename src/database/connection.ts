import mongoose, { MongooseError } from "mongoose";
import { client } from "./redis.connection";
import { DB_URL } from "../config/config.service";

if (!DB_URL) {
    throw new Error("DB_URL is missing from the environment");
}

mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB connection lost!");
});

mongoose.connection.on("error", (error: MongooseError) => {
    console.error("MongoDB runtime error:", error.message);
});

const dbConnection = async () => {
    const uri = DB_URL;
    if (!uri) {
        throw new Error("DB_URL is missing from the environment");
    }

    try {
        console.log("Connecting to MongoDB.....");

        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(uri, {
                serverSelectionTimeoutMS: 10000,
                maxPoolSize: 10,
            });

            await mongoose.syncIndexes();
        }

        console.log("MongoDB connected successfully!");

        if (!client.isOpen) {
            await client.connect();
        }

        console.log("Redis connected successfully.");

        return mongoose.connection;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("Database connection failed:", message);
        throw error;
    }
};

export const closeDBConnection = async () => {
    try {
        if (client.isOpen) {
            await client.quit();
            console.log("Redis connection closed.");
        }

        if (mongoose.connection.readyState !== 0) {
            await mongoose.connection.close();
            console.log("MongoDB connection closed.");
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("Failed to close connections:", message);
        throw error;
    }
};

export default dbConnection;
