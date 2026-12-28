import { execFileSync, spawnSync } from 'node:child_process';

const WP_ENV_OPTIONS = {
	encoding: 'utf8',
	stdio: [ 'ignore', 'pipe', 'pipe' ],
	env: { ...process.env, NODE_OPTIONS: '--dns-result-order=ipv4first --no-network-family-autoselection' },
} as const;

function wpEnvArgs( args: string[] ) {
	return [ 'wp-env', 'run', 'cli', 'wp', ...args ];
}

export function runWp( args: string[] ) {
	return execFileSync( 'npx', wpEnvArgs( args ), WP_ENV_OPTIONS ).trim();
}

// WP-CLI prints warnings to stderr, which runWp drops.
export function runWpWithWarnings( args: string[] ) {
	const result = spawnSync( 'npx', wpEnvArgs( args ), WP_ENV_OPTIONS );
	if ( result.status !== 0 ) {
		throw new Error( `wp ${ args.join( ' ' ) } failed: ${ result.stderr }` );
	}
	return `${ result.stdout }\n${ result.stderr }`;
}
