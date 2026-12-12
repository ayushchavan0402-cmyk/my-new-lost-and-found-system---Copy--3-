const mongoose = require("mongoose");

let memoryServer = null;

const MONGO_OPTIONS = {
  serverSelectionTimeoutMS: 5000,
};

/**
 * Connect to MongoDB using MONGO_URI.
 * Optionally supports USE_MEMORY_DB=true for zero-install local demos/tests.
 *
 * On connection failure, prints a friendly, secret-free message and exits
 * with code 1 so the startup never silently continues without a database.
 */
async function connectDB() {
  let uri = process.env.MONGO_URI;

  if (process.env.USE_MEMORY_DB === "true") {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
    console.log("🧪 Using in-memory MongoDB instance for development/testing");
  }

  if (!uri || !uri.trim()) {
    console.error(
      "❌ FATAL: MONGO_URI is missing or empty in your .env file.\n" +
        "   Set MONGO_URI to your MongoDB Atlas connection string.\n" +
        "   Never commit your .env file or share the URI."
    );
    process.exit(1);
  }

  try {
    await mongoose.connect(uri, MONGO_OPTIONS);
    console.log("✅ MongoDB Connected");
  } catch (err) {
    // Never print the full URI, username, or password.
    const message = String(err.message || "");
    console.error("❌ FATAL: Could not connect to MongoDB.");
    if (
      message.includes("Authentication failed") ||
      message.includes("AuthError") ||
      /bad auth/i.test(message) ||
      /user not found/i.test(message)
    ) {
      console.error(
        "   Reason: Invalid MongoDB username or password in MONGO_URI."
      );
    } else if (
      /not permitted|whitelist|network access|ip address/i.test(message) ||
      err.name === "MongoServerSelectionError"
    ) {
      console.error(
        "   Reason: Cannot reach your MongoDB Atlas cluster. Add your current IP address to the Atlas Network Access whitelist (Network Access -> ADD IP ADDRESS)."
      );
    } else {
      console.error(`   Reason: ${err.name || "connection error"}`);
    }
    process.exit(1);
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, disconnectDB };
