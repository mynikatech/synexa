import java.net.URI
import java.net.URLDecoder

plugins {
    id("org.liquibase.gradle")
}

dependencies {
    liquibaseRuntime("org.liquibase:liquibase-core:4.29.2")
    liquibaseRuntime("org.postgresql:postgresql:42.7.8")
    liquibaseRuntime("info.picocli:picocli:4.6.1")
}

val dbEnvironment = (project.findProperty("dbEnvironment")?.toString() ?: "local").lowercase()
require(dbEnvironment in setOf("local", "dev", "prod")) {
    "Unsupported DB environment '$dbEnvironment'. Expected local, dev or prod."
}
val targetDatabase = if (dbEnvironment == "prod") "synexa" else "synexa_dev"
val migrationLogin = if (dbEnvironment == "prod") "synexa_prod_user" else "synexa_dev_user"
val targetSchema = if (dbEnvironment == "prod") "synexa" else "synexadev"
val environmentDirectory = project.file("env/$dbEnvironment")
val propertiesFile = environmentDirectory.resolve("liquibase.$dbEnvironment.properties")
val properties = java.util.Properties()
if (propertiesFile.exists()) propertiesFile.inputStream().use { properties.load(it) }
fun configured(prop: String, env: String, fileKey: String): String =
    (project.findProperty(prop)?.toString() ?: System.getenv(env) ?: properties.getProperty(fileKey))?.trim().orEmpty()

val dbUrl = configured("liquibaseUrl", "LIQUIBASE_URL", "url")
val dbUser = configured("liquibaseUsername", "LIQUIBASE_USERNAME", "username")
// Passwords can contain leading/trailing spaces. Don't trim.
val dbPassword = project.findProperty("liquibasePassword")?.toString()
    ?: System.getenv("LIQUIBASE_PASSWORD") ?: properties.getProperty("password") ?: ""

liquibase {
    activities {
        create("main") {
            arguments = mapOf(
                "url" to dbUrl,
                "username" to dbUser,
                "password" to dbPassword,
                // The environment bootstrap creates the schema before Liquibase.
                "defaultSchemaName" to targetSchema,
                "liquibaseSchemaName" to targetSchema,
                "changelogFile" to "env/$dbEnvironment/db.changelog-master.$dbEnvironment.yaml",
                "classpath" to project.projectDir.absolutePath,
                "logLevel" to "info"
            )
        }
    }
    runList = "main"
}

// Restrict the shared-cluster migration project to reviewed forward changes.
// The plugin's other tasks (dropAll, rollback, sync, etc.) are not enabled.
val migrationCommands = setOf("update", "updateSql", "updateSQL", "validate", "status")
tasks.withType<org.liquibase.gradle.LiquibaseTask>().configureEach {
    doFirst {
        require(name in migrationCommands) {
            "Liquibase command '$name' is disabled for Synexa. Use a reviewed forward changeset."
        }
        require(dbUrl.startsWith("jdbc:postgresql://") && dbUser.isNotBlank() && dbPassword.isNotBlank()) {
            "Configure the Synexa connection in DB/env/$dbEnvironment/liquibase.$dbEnvironment.properties or LIQUIBASE_URL/USERNAME/PASSWORD."
        }
        // Reject accidental Memgine/Apnafund or mismatched database names. LOCAL/DEV intentionally share names; use different hosts.
        val targetUri = URI(dbUrl.removePrefix("jdbc:"))
        require(targetUri.path == "/$targetDatabase" &&
            targetUri.userInfo == null &&
            (targetUri.rawQuery ?: "").split("&").none {
                URLDecoder.decode(it.substringBefore("="), Charsets.UTF_8)
                    .lowercase() in setOf("databasename", "database", "dbname", "user")
            } && dbUser == migrationLogin) {
            "Expected dedicated database '$targetDatabase' and migration login '$migrationLogin'."
        }
        logger.lifecycle("Synexa Liquibase: environment=$dbEnvironment, database=$targetDatabase, schema=$targetSchema")
    }
}
