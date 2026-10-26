import { sqliteDbAdapter } from '../api/db-sqlite.ts';
import { defineStoreAcceptance } from
    './store-acceptance.ts';

defineStoreAcceptance(
    'sqlite',
    async () => sqliteDbAdapter(),
);
