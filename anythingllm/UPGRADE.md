# Chart 1.0.25

Supported paths are a fresh install and an in-place upgrade from chart 1.0.24. Both charts use AnythingLLM 1.18.0. Keep the original persistent storage, including the database, .env and comkey. Chart 1.0.25 does not export configuration from an older container or create a migration backup.

The main container starts as UID 1000. On first install it sets storage and comkey to mode 0770 and the persistent .env to 0600. It initializes .env from the image only when .env is missing. On upgrade or restart it reuses the existing persistent .env and leaves directory and file permissions in place.

Charts earlier than 1.0.23 kept .env in the container layer, so a direct upgrade from them loses it. In that case the container logs a warning and starts the existing database with the image's default .env. Accounts, workspaces and documents stay in the database; the LLM provider settings and the single-user password, which lived in .env, must be configured again.
