// Fail without printing a connection string or password.
try {
  const url = new URL(process.env.DATABASE_URL);
  if (!["postgresql:", "postgres:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" || url.port !== "5432" ||
      url.pathname !== "/synexa_dev" ||
      decodeURIComponent(url.username) !== "synexa_app_dev" ||
      !url.password || url.password === "REPLACE_ME" || url.search || url.hash) {
    throw new Error("Unexpected local database target");
  }
} catch {
  console.error("Configure the local synexa_app_dev URL (127.0.0.1:5432/synexa_dev) in synexa.env.");
  process.exitCode = 1;
}
