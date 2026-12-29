import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const THEME_ROOT = path.join( __dirname, '..', '..' );

test( 'home page loads with a title', async ( { page } ) => {
	const response = await page.goto( '/' );

	expect( response?.status() ).toBe( 200 );
	await expect( page ).toHaveTitle( /\S/ );
} );

test( 'theme assets carry a content hash version so caches fetch changed files', async ( { page } ) => {
	await page.goto( '/' );

	const assets = [
		{ selector: 'link#terminal-os-site-css', attribute: 'href', path: 'assets/css/site.css' },
		...[ 'theme', 'app', 'palette', 'ticker' ].map( ( scriptName ) => ( {
			selector: `script#terminal-os-${ scriptName }-js`,
			attribute: 'src',
			path: `assets/js/${ scriptName }.js`,
		} ) ),
	];
	for ( const asset of assets ) {
		const contentHash = createHash( 'md5' ).update( readFileSync( path.join( THEME_ROOT, asset.path ) ) ).digest( 'hex' ).slice( 0, 8 );
		await expect( page.locator( asset.selector ) ).toHaveAttribute( asset.attribute, new RegExp( `[?&]ver=${ contentHash }(&|$)` ) );
	}
} );
