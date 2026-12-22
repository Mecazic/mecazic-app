// ESLint (Next 16 n'a plus `next lint`) : règles officielles Next + React Hooks.
// Lancer : npm run lint
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';

export default defineConfig([
    ...nextVitals,
    {
        // Conseils du React Compiler (performance), pas des bugs : en avertissement
        rules: {
            'react-hooks/set-state-in-effect': 'warn',
            'react-hooks/immutability': 'warn',
        },
    },
    globalIgnores(['.next/**', 'out/**', 'build/**', 'node_modules/**', 'supabase/**', 'next-env.d.ts']),
]);
