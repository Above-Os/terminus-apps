# Chart 1.0.25

Supported paths are a fresh install and an in-place upgrade from chart 1.0.24. Both charts use AnythingLLM 1.18.0. Keep the original persistent storage, including the database, .env and comkey. Chart 1.0.25 does not export configuration from an older container or create a migration backup.

The main container starts as UID 1000. It sets storage and comkey to mode 0770 and the persistent .env to 0600. On first install it initializes .env from the image. If the database exists and .env is missing, restore the original .env before restarting.
