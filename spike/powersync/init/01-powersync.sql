-- Roda uma vez, quando o volume do Postgres do spike é criado (antes das migrações da API).
-- Papel de replicação só com leitura; a publicação cobre as tabelas que o sync config usa e as
-- que forem criadas depois, porque as migrações ainda não rodaram neste ponto.
CREATE ROLE powersync_role WITH REPLICATION BYPASSRLS LOGIN PASSWORD 'powersync_role';
GRANT USAGE ON SCHEMA public TO powersync_role;
ALTER DEFAULT PRIVILEGES FOR ROLE fittrack IN SCHEMA public GRANT SELECT ON TABLES TO powersync_role;
CREATE PUBLICATION powersync FOR ALL TABLES;
