
import { createClient } from "redis";
import { REDIS_URI } from "../config/config.service";

if (!REDIS_URI) {
  throw new Error("REDIS_URI is missing from the environment");
}

export const client = createClient({ url: REDIS_URI });

client.on("error", (error) => {
  console.error("Redis Client Error:", error.message);
});

client.on("ready", () => {
  console.log("Redis connected successfully!");
});

client.on("reconnecting", () => {
  console.warn("Redis reconnecting...");
});

export const connectRedis = async (): Promise<void> => {
  await client.connect();
};

export const disconnectRedis = async (): Promise<void> => {
  await client.quit();
};
