import dotenv from "dotenv";
import neo4j from "neo4j-driver";
import { Pinecone } from "@pinecone-database/pinecone";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

let cachedDriver = null;
let cachedPineconeIndex = null;
let cachedLlm = null;
let cachedGenai = null;

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

export function isLiveConfigured() {
  return Boolean(
    process.env.NEO4J_URI &&
      process.env.NEO4J_USERNAME &&
      process.env.NEO4J_PASSWORD &&
      process.env.PINECONE_API_KEY &&
      process.env.PINECONE_INDEX_NAME &&
      process.env.GEMINI_API_KEY
  );
}

export function getNeo4jDriver() {
  if (!cachedDriver) {
    cachedDriver = neo4j.driver(
      requireEnv("NEO4J_URI"),
      neo4j.auth.basic(requireEnv("NEO4J_USERNAME"), requireEnv("NEO4J_PASSWORD"))
    );
  }
  return cachedDriver;
}

export function getPineconeIndex() {
  if (!cachedPineconeIndex) {
    const pinecone = new Pinecone({ apiKey: requireEnv("PINECONE_API_KEY") });
    cachedPineconeIndex = pinecone.index(requireEnv("PINECONE_INDEX_NAME"));
  }
  return cachedPineconeIndex;
}

export function getLlm() {
  if (!cachedLlm) {
    cachedLlm = new ChatGoogleGenerativeAI({
      model: "gemini-2.5-flash",
      apiKey: requireEnv("GEMINI_API_KEY"),
      temperature: 0,
    });
  }
  return cachedLlm;
}

export function getGenAI() {
  if (!cachedGenai) {
    cachedGenai = new GoogleGenAI({ apiKey: requireEnv("GEMINI_API_KEY") });
  }
  return cachedGenai;
}

export async function embedText(text, genaiClient = getGenAI()) {
  const response = await genaiClient.models.embedContent({
    model: "gemini-embedding-001",
    contents: text,
  });
  return response.embeddings[0].values;
}

export async function checkConnectionsHealth() {
  const status = {
    configured: isLiveConfigured(),
    neo4j: "not_configured",
    pinecone: "not_configured",
    gemini: process.env.GEMINI_API_KEY ? "configured" : "not_configured",
  };

  if (process.env.NEO4J_URI && process.env.NEO4J_USERNAME && process.env.NEO4J_PASSWORD) {
    try {
      await getNeo4jDriver().verifyConnectivity();
      status.neo4j = "up";
    } catch (err) {
      status.neo4j = `down: ${err.message}`;
    }
  }

  if (process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX_NAME) {
    try {
      await getPineconeIndex().describeIndexStats();
      status.pinecone = "up";
    } catch (err) {
      status.pinecone = `down: ${err.message}`;
    }
  }

  return status;
}

export async function closeConnections() {
  if (cachedDriver) {
    await cachedDriver.close();
    cachedDriver = null;
  }
}
