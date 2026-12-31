// Node 20.19+ supports loadEnvFile. Existing process environment takes priority.
import {loadEnvFile} from "node:process";
import {existsSync} from "node:fs";
if(existsSync(".env"))loadEnvFile(".env");
