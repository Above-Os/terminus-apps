import { createHash } from 'node:crypto';

// Run only from the installer. The persistent secret identifies this installation
// across retries and upgrades. User input never supplies a SQL identifier.
export async function ensureDatabase(query, password) {
  if (!/^[A-Za-z0-9]{64}$/.test(password ?? '')) throw Error('Invalid installation secret');
  const digest = createHash('sha256').update('rerun/database/v1:').update(password).digest('hex');
  const db = 'rerun_' + digest.slice(0,24);
  const role = db + '_owner';
  const marker = 'rerun/db/v1/' + digest.slice(24);
  const lookupRole = () => query(`select shobj_description(oid,'pg_authid') as marker,
    rolcanlogin and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls) as limited
    from pg_roles where rolname='${role}'`);
  if (!(await lookupRole()).length) {
    // Top-level DDL only. The role and its ownership marker commit together.
    try {
      await query(`begin;
        create role ${role} login password '${password}' nosuperuser nocreaterole nocreatedb noreplication nobypassrls;
        comment on role ${role} is '${marker}';
        grant ${role} to postgres;
        commit`);
    } catch (cause) {
      if (!(await lookupRole()).length) throw cause;
    }
  }
  const [registered] = await lookupRole();
  if (registered?.marker !== marker || !registered.limited) throw Error('Database role ownership mismatch');
  const lookupDb = () => query(`select pg_get_userbyid(datdba) as owner from pg_database where datname='${db}'`);
  if (!(await lookupDb()).length) {
    try {
      await query(`create database ${db} with owner ${role} template template0 allow_connections false`);
    } catch (cause) {
      if (!(await lookupDb()).length) throw cause;
    }
  }
  if ((await lookupDb())[0]?.owner !== role) throw Error('Database ownership mismatch');
  await query(`begin;
    revoke all on database ${db} from public;
    grant connect, temporary on database ${db} to ${role};
    alter database ${db} allow_connections true;
    commit`);
  return { database: db, owner: role };
}
