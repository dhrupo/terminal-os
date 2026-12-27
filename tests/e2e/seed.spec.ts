import { test, expect } from '@playwright/test';
import { runWp } from './wp-cli';

// These tests change the shared site, so playwright.config.ts runs them alone, before every other spec.
test.describe.configure( { mode: 'serial' } );

const SEED_FILE = 'wp-content/themes/terminal-os/bin/seed-content.php';

function runSeed() {
	return runWp( [ 'eval-file', SEED_FILE ] );
}

function listPageIds( status: string, slug: string ) {
	const ids = runWp( [ 'post', 'list', '--post_type=page', `--post_status=${ status }`, `--name=${ slug }`, '--field=ID' ] );
	return ids ? ids.split( '\n' ).map( Number ) : [];
}

function readOption( name: string ) {
	return runWp( [ 'option', 'get', name ] );
}

function findHomeId() {
	const [ homeId ] = listPageIds( 'publish', 'home' );
	expect( homeId, 'a published Home page exists before the test' ).toBeTruthy();
	return homeId;
}

test.describe( 'seed-content.php', () => {
	test( '(a) a first run creates the Home page and makes it the front page', () => {
		const originalHomeId = String( findHomeId() );
		const originalContent = runWp( [ 'post', 'get', originalHomeId, '--field=post_content' ] );
		runWp( [ 'post', 'delete', originalHomeId, '--force' ] );
		expect( listPageIds( 'any', 'home' ) ).toEqual( [] );

		try {
			runSeed();

			const homeIds = listPageIds( 'publish', 'home' );
			expect( homeIds ).toHaveLength( 1 );
			expect( readOption( 'show_on_front' ) ).toBe( 'page' );
			expect( Number( readOption( 'page_on_front' ) ) ).toBe( homeIds[ 0 ] );
		} finally {
			// Keep hand edits made on the dev site; only the Home page ID changes.
			for ( const homeId of listPageIds( 'publish', 'home' ) ) {
				runWp( [ 'post', 'update', String( homeId ), `--post_content=${ originalContent }` ] );
			}
		}
	} );

	test( '(b) a second run keeps the same Home page and front page', () => {
		runSeed();
		const homeIdsAfterFirstRun = listPageIds( 'any', 'home' );

		runSeed();

		expect( listPageIds( 'any', 'home' ) ).toEqual( homeIdsAfterFirstRun );
		expect( homeIdsAfterFirstRun ).toHaveLength( 1 );
		expect( Number( readOption( 'page_on_front' ) ) ).toBe( homeIdsAfterFirstRun[ 0 ] );
	} );

	test( '(c) a re-run keeps an edit made to the Home page', () => {
		const homeId = String( findHomeId() );
		const originalContent = runWp( [ 'post', 'get', homeId, '--field=post_content' ] );
		const editedContent = originalContent + '\n\n<!-- wp:paragraph --><p>edited by hand</p><!-- /wp:paragraph -->';
		try {
			runWp( [ 'post', 'update', homeId, `--post_content=${ editedContent }` ] );

			runSeed();

			expect( runWp( [ 'post', 'get', homeId, '--field=post_content' ] ) ).toContain( 'edited by hand' );
		} finally {
			runWp( [ 'post', 'update', homeId, `--post_content=${ originalContent }` ] );
		}
	} );

	test( '(d) a re-run neither duplicates nor restores a trashed Home page', () => {
		const homeId = findHomeId();
		try {
			runWp( [ 'post', 'delete', String( homeId ) ] );
			expect( listPageIds( 'trash', 'home__trashed' ) ).toEqual( [ homeId ] );

			runSeed();

			expect( listPageIds( 'publish', 'home' ) ).toEqual( [] );
			expect( listPageIds( 'trash', 'home__trashed' ) ).toEqual( [ homeId ] );
			// Core resets the front page to latest posts on trash; the seed must not point it at page 0.
			expect( readOption( 'show_on_front' ) ).toBe( 'posts' );
		} finally {
			runWp( [ 'eval', `wp_untrash_post( ${ homeId } ); wp_publish_post( ${ homeId } );` ] );
			for ( const duplicateId of listPageIds( 'any', 'home' ).filter( ( id ) => id !== homeId ) ) {
				runWp( [ 'post', 'delete', String( duplicateId ), '--force' ] );
			}
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
		}
	} );
} );
