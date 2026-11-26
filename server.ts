import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import cors from "cors";
import bodyParser from "body-parser";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.join(__dirname, "db.json");
// Set JWT_SECRET in the environment for any real deployment; the fallback is for local dev only.
const JWT_SECRET = process.env.JWT_SECRET || "skill-connect-secret-key";
if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  // Tokens signed with the public fallback secret can be forged by anyone.
  console.error("JWT_SECRET must be set when NODE_ENV=production");
  process.exit(1);
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readDB() {
  const data = fs.readFileSync(DB_PATH, "utf-8");
  return JSON.parse(data);
}

// Write to a temp file and rename so a crash mid-write cannot leave a truncated db.json.
function writeDB(data: any) {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, DB_PATH);
}

async function startServer() {
  const app = express();
  const parsedPort = Number(process.env.PORT);
  const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3000;

  app.use(cors());
  app.use(bodyParser.json());

  // Auth Middleware
  const authenticateToken = (req: any, res: any, next: any) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.sendStatus(401);

    jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
      if (err) return res.sendStatus(403);
      req.user = user;
      next();
    });
  };

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // User Registration
  app.post("/api/auth/register", async (req, res) => {
    const { email: rawEmail, password, name } = req.body ?? {};
    // Normalise so "User@Example.com " and "user@example.com" are the same account.
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : rawEmail;
    if (
      typeof email !== "string" || !EMAIL_RE.test(email) ||
      typeof password !== "string" || password.length < 6 ||
      typeof name !== "string" || !name.trim()
    ) {
      return res.status(400).json({
        message: "A valid email, a name and a password of at least 6 characters are required",
      });
    }
    const db = readDB();

    if (db.users.find((u: any) => u.email === email)) {
      return res.status(400).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
      id: randomUUID(),
      email,
      password: hashedPassword,
      name,
      skills: [],
      education: "",
      interests: [],
      assessments: []
    };

    db.users.push(newUser);
    writeDB(db);

    const token = jwt.sign({ id: newUser.id, email: newUser.email }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user: { id: newUser.id, email: newUser.email, name: newUser.name } });
  });

  // User Login
  app.post("/api/auth/login", async (req, res) => {
    const { email: rawEmail, password } = req.body ?? {};
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : rawEmail;
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ message: "Email and password are required" });
    }
    const db = readDB();
    const user = db.users.find((u: any) => u.email === email);

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user: { id: user.id, email: user.email, name: user.name } });
  });

  // Get User Profile
  app.get("/api/user/profile", authenticateToken, (req: any, res) => {
    const db = readDB();
    const user = db.users.find((u: any) => u.id === req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    
    const { password, ...userProfile } = user;
    res.json(userProfile);
  });

  // Update User Profile
  app.put("/api/user/profile", authenticateToken, (req: any, res) => {
    const db = readDB();
    const userIndex = db.users.findIndex((u: any) => u.id === req.user.id);
    if (userIndex === -1) return res.status(404).json({ message: "User not found" });

    // Only allow whitelisted fields so clients cannot overwrite id, email or password.
    const allowed = ["name", "skills", "education", "interests", "assessments"];
    const body = req.body ?? {};
    const updates: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in body) updates[key] = body[key];
    }

    // Reject values of the wrong type so a bad request cannot corrupt the stored profile.
    const isStringArray = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
    if (
      ("name" in updates && (typeof updates.name !== "string" || !updates.name.trim())) ||
      ("education" in updates && typeof updates.education !== "string") ||
      ("skills" in updates && !isStringArray(updates.skills)) ||
      ("interests" in updates && !isStringArray(updates.interests)) ||
      ("assessments" in updates && !Array.isArray(updates.assessments))
    ) {
      return res.status(400).json({ message: "Invalid profile field types" });
    }

    db.users[userIndex] = { ...db.users[userIndex], ...updates };
    writeDB(db);
    res.json({ message: "Profile updated successfully" });
  });

  // Get Jobs
  app.get("/api/jobs", (req, res) => {
    const db = readDB();
    res.json(db.jobs);
  });

  // Get Courses
  app.get("/api/courses", (req, res) => {
    const db = readDB();
    res.json(db.courses);
  });

  // Return JSON (not an HTML stack trace) for malformed request bodies and other errors.
  app.use((err: any, req: any, res: any, next: any) => {
    if (res.headersSent) return next(err);
    const status = err?.status >= 400 && err?.status < 500 ? err.status : 500;
    res.status(status).json({
      message: status === 400 ? "Malformed request body" : status === 500 ? "Internal server error" : "Request failed",
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
