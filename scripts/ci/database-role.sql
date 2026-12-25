-- Disposable CI database only. Production credentials never enter this job.
CREATE ROLE netrokona_ci LOGIN PASSWORD 'ci-local-only' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER DATABASE nazrul_integration OWNER TO netrokona_ci;
\connect nazrul_integration
ALTER SCHEMA public OWNER TO netrokona_ci;
