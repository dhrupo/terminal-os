import { test, expect } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runWp } from './wp-cli';

const SITE = 'http://localhost:8888';
const BUNDLE_FIXTURE = path.join( __dirname, 'fixtures', 'devto-bundle.json' );
const APP_PASSWORD_NAME = 'e2e-import';
// The chromium project runs at the same time and checks the newest posts, so posts made here must sort last.
const OLDER_THAN_SEEDED_POSTS = '2000-01-01 00:00:00';

type BundlePost = { slug: string; title: string; tags: string[]; cover: string; images: string[]; content: string };

// One worker (the import project): WordPress keeps all application passwords in one user meta value, so two workers
// creating theirs at once overwrite each other and one push gets a 401.
test.describe.configure( { mode: 'default' } );

let appPassword = '';
let currentTestFiles: { bundleFile: string; ledgerFile: string } | null = null;

test.beforeAll( () => {
	appPassword = runWp( [ 'user', 'application-password', 'create', 'admin', APP_PASSWORD_NAME, '--porcelain' ] );
} );

test.afterAll( () => {
	const uuids = runWp( [ 'user', 'application-password', 'list', 'admin', `--name=${ APP_PASSWORD_NAME }`, '--field=uuid' ] );
	for ( const uuid of uuids.split( '\n' ).filter( Boolean ) ) {
		runWp( [ 'user', 'application-password', 'delete', 'admin', uuid ] );
	}
} );

// Undo after every test, failed ones too, so a red run leaves nothing on the dev site.
test.afterEach( () => {
	if ( currentTestFiles && existsSync( currentTestFiles.ledgerFile ) ) {
		runImport( 'undo', currentTestFiles.bundleFile, currentTestFiles.ledgerFile );
	}
	currentTestFiles = null;
} );

// Each test gets its own slug and tag, so one test's leftovers never change another's result.
function writeBundleForTest( name: string, editPost: ( post: BundlePost ) => void = () => {} ) {
	const bundle = JSON.parse( readFileSync( BUNDLE_FIXTURE, 'utf8' ) );
	const post: BundlePost = bundle.posts[ 0 ];
	post.slug = `e2e-import-${ name }`;
	post.tags = [ `e2e-import-tag-${ name }` ];
	editPost( post );
	deletePostsWithSlug( post.slug );
	const folder = mkdtempSync( path.join( tmpdir(), 'import-devto-' ) );
	const bundleFile = path.join( folder, 'bundle.json' );
	writeFileSync( bundleFile, JSON.stringify( bundle ) );
	currentTestFiles = { bundleFile, ledgerFile: path.join( folder, 'ledger.json' ) };
	return { post, ...currentTestFiles };
}

const SCRIPT_ARGS = [ 'bin/import-devto.mjs', '--site', SITE, '--user', 'admin' ];

function runImport( command: 'push' | 'undo' | 'update', bundleFile: string, ledgerFile: string ) {
	const result = spawnSync( 'node', [ ...SCRIPT_ARGS, command, '--bundle', bundleFile, '--ledger', ledgerFile ], {
		encoding: 'utf8',
		env: { ...process.env, WP_APP_PASSWORD: appPassword },
	} );
	return { status: result.status, output: `${ result.stdout }${ result.stderr }` };
}

// Async, so a fixture server in this worker can answer while the script runs.
function runScript( args: string[], env: Record<string, string> ): Promise<{ status: number | null; output: string }> {
	return new Promise( ( resolve ) => {
		const child = spawn( 'node', [ ...SCRIPT_ARGS, ...args ], { env: { ...process.env, ...env } } );
		let output = '';
		child.stdout.on( 'data', ( chunk ) => ( output += chunk ) );
		child.stderr.on( 'data', ( chunk ) => ( output += chunk ) );
		child.on( 'close', ( status ) => resolve( { status, output } ) );
	} );
}

async function serveFixedResponse( status: number, contentType: string, body: string | Buffer ) {
	let requests = 0;
	const server = createServer( ( request, response ) => {
		requests++;
		response.writeHead( status, { 'Content-Type': contentType } );
		response.end( body );
	} );
	await new Promise<void>( ( resolve ) => server.listen( 0, '127.0.0.1', resolve ) );
	return { server, site: `http://127.0.0.1:${ ( server.address() as AddressInfo ).port }`, countRequests: () => requests };
}

function makeTempFilePath( name = 'ledger.json' ) {
	return path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-' ) ), name );
}

function runBundle( args: string[] ) {
	return runScript( [ 'bundle', ...args ], { WP_PASSWORD: 'password' } );
}

const MISSING_IMAGE = `${ SITE }/wp-content/themes/terminal-os/assets/img/e2e-missing.png`;

function pointFirstImageAt( post: BundlePost, url: string ) {
	const original = { images: post.images, content: post.content };
	post.content = post.content.split( post.images[ 0 ] ).join( url );
	post.images = [ url ];
	return original;
}

function deletePostsWithSlug( slug: string ) {
	for ( const name of [ slug, `${ slug }__trashed` ] ) {
		const ids = runWp( [ 'post', 'list', '--post_type=post', `--name=${ name }`, '--post_status=publish,draft,trash', '--field=ID' ] );
		for ( const id of ids.split( '\n' ).filter( Boolean ) ) {
			runWp( [ 'post', 'delete', id, '--force' ] );
		}
	}
}

function countTagsNamed( name: string ) {
	return runWp( [ 'term', 'list', 'post_tag', `--name=${ name }`, '--format=count' ] );
}

test.describe( 'import-devto push and undo', () => {
	test( 'a first run makes the post with its date, tag, excerpt and images; undo removes all of it', async ( { page, request } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'first-run' );

		const push = runImport( 'push', bundleFile, ledgerFile );
		expect( push.status, push.output ).toBe( 0 );

		await page.goto( `/blog/${ post.slug }/` );
		const main = page.locator( 'main' );
		await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'e2e imported post' );
		await expect( main.locator( 'time' ) ).toHaveAttribute( 'datetime', /^2024-05-06T07:08:09/ );
		await expect( main ).toContainText( 'Imported body text.' );
		await expect( main.getByRole( 'link', { name: post.tags[ 0 ], exact: true } ) ).toBeVisible();
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveAttribute( 'content', 'A post copied from dev.to by the import script.' );

		const cover = main.locator( 'figure.wp-block-post-featured-image img' );
		const inline = main.getByRole( 'img', { name: 'inline picture' } );
		const imageSources: string[] = [];
		for ( const image of [ cover, inline ] ) {
			const source = ( await image.getAttribute( 'src' ) ) ?? '';
			expect( source ).toMatch( new RegExp( `^${ SITE }/wp-content/uploads/.+\\.png$` ) );
			expect( await image.evaluate( ( element: HTMLImageElement ) => element.naturalWidth ) ).toBeGreaterThan( 0 );
			imageSources.push( source );
		}

		const undo = runImport( 'undo', bundleFile, ledgerFile );
		expect( undo.status, undo.output ).toBe( 0 );

		expect( ( await request.get( `/blog/${ post.slug }/` ) ).status() ).toBe( 404 );
		for ( const source of imageSources ) {
			expect( ( await request.get( source ) ).status(), source ).toBe( 404 );
		}
		expect( countTagsNamed( post.tags[ 0 ] ) ).toBe( '0' );
		expect( ( await request.get( '/blog/e2e-single-post/' ) ).status() ).toBe( 200 );
	} );

	test( 'a second run keeps a post it made earlier and makes nothing new', () => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'second-run' );
		const firstPush = runImport( 'push', bundleFile, ledgerFile );
		expect( firstPush.status, firstPush.output ).toBe( 0 );
		const ledgerAfterFirstRun = readFileSync( ledgerFile, 'utf8' );

		const secondPush = runImport( 'push', bundleFile, ledgerFile );

		expect( secondPush.status, secondPush.output ).toBe( 0 );
		expect( secondPush.output ).toContain( `kept: ${ post.slug }` );
		expect( readFileSync( ledgerFile, 'utf8' ) ).toBe( ledgerAfterFirstRun );
		expect( runWp( [ 'post', 'list', '--post_type=post', `--name=${ post.slug }`, '--format=count' ] ) ).toBe( '1' );
	} );

	test( 'a slug held by a post it did not make is skipped, reported and never touched by undo', async ( { request } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'not-ours' );
		const ownPostId = runWp( [ 'post', 'create', `--post_name=${ post.slug }`, '--post_title=Own post', '--post_status=publish', `--post_date=${ OLDER_THAN_SEEDED_POSTS }`, '--porcelain' ] );
		try {
			const push = runImport( 'push', bundleFile, ledgerFile );

			expect( push.status, push.output ).not.toBe( 0 );
			expect( push.output ).toContain( `skipped: not ours: ${ post.slug }` );
			expect( push.output ).not.toContain( 'made:' );
			const undo = runImport( 'undo', bundleFile, ledgerFile );
			expect( undo.output ).not.toContain( 'deleted:' );
			expect( runWp( [ 'post', 'get', ownPostId, '--field=post_title' ] ) ).toBe( 'Own post' );
			expect( ( await request.get( `/blog/${ post.slug }/` ) ).status() ).toBe( 200 );
		} finally {
			deletePostsWithSlug( post.slug );
		}
	} );

	test( 'a slug held by a trashed post is skipped and reported, and the post stays in the trash', () => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'in-trash' );
		const trashedPostId = runWp( [ 'post', 'create', `--post_name=${ post.slug }`, '--post_title=Trashed post', '--post_status=publish', `--post_date=${ OLDER_THAN_SEEDED_POSTS }`, '--porcelain' ] );
		runWp( [ 'post', 'delete', trashedPostId ] );

		const push = runImport( 'push', bundleFile, ledgerFile );

		expect( push.status, push.output ).not.toBe( 0 );
		expect( push.output ).toContain( `skipped: in trash: ${ post.slug }` );
		expect( push.output ).not.toContain( 'made:' );
		expect( runWp( [ 'post', 'get', trashedPostId, '--field=post_status' ] ) ).toBe( 'trash' );
		deletePostsWithSlug( post.slug );
	} );

	test( 'a tag that already exists is reused, and undo keeps it', async ( { page } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'existing-tag' );
		const tagName = post.tags[ 0 ];
		if ( '0' === countTagsNamed( tagName ) ) {
			runWp( [ 'term', 'create', 'post_tag', tagName ] );
		}

		const push = runImport( 'push', bundleFile, ledgerFile );

		expect( push.status, push.output ).toBe( 0 );
		expect( countTagsNamed( tagName ) ).toBe( '1' );
		await page.goto( `/blog/${ post.slug }/` );
		await expect( page.locator( 'main' ).getByRole( 'link', { name: tagName, exact: true } ) ).toBeVisible();
		expect( runImport( 'undo', bundleFile, ledgerFile ).status ).toBe( 0 );
		expect( countTagsNamed( tagName ) ).toBe( '1' );
		runWp( [ 'term', 'delete', 'post_tag', tagName, '--by=slug' ] );
	} );

	test( 'a failed image download stops before the post is made, names the image, and undo removes what was made', async ( { request } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'image-fails', ( bundlePost ) => {
			pointFirstImageAt( bundlePost, MISSING_IMAGE );
		} );

		const push = runImport( 'push', bundleFile, ledgerFile );

		expect( push.status, push.output ).not.toBe( 0 );
		expect( push.output ).toContain( MISSING_IMAGE );
		expect( push.output ).not.toContain( 'made:' );
		expect( ( await request.get( `/blog/${ post.slug }/` ) ).status() ).toBe( 404 );
		const undo = runImport( 'undo', bundleFile, ledgerFile );
		expect( undo.output.match( /^deleted: media /gm ) ?? [], undo.output ).toHaveLength( 1 );
	} );

	test( 'a re-run after a stopped run reuses the media it already uploaded and makes the rest', async ( { page } ) => {
		test.setTimeout( 60_000 );
		let original = { images: [] as string[], content: '' };
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'stopped-run', ( bundlePost ) => {
			original = pointFirstImageAt( bundlePost, MISSING_IMAGE );
		} );
		const stoppedPush = runImport( 'push', bundleFile, ledgerFile );
		expect( stoppedPush.status, stoppedPush.output ).not.toBe( 0 );
		const coverId = JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).media[ 0 ].id;
		writeFileSync( bundleFile, JSON.stringify( { posts: [ { ...post, ...original } ] } ) );

		const rerun = runImport( 'push', bundleFile, ledgerFile );

		expect( rerun.status, rerun.output ).toBe( 0 );
		expect( rerun.output ).toContain( `made: ${ post.slug }` );
		const madePostId = runWp( [ 'post', 'list', '--post_type=post', `--name=${ post.slug }`, '--field=ID' ] );
		expect( runWp( [ 'post', 'meta', 'get', madePostId, '_thumbnail_id' ] ) ).toBe( String( coverId ) );
		await page.goto( `/blog/${ post.slug }/` );
		await expect( page.locator( 'main' ).getByRole( 'img', { name: 'inline picture' } ) ).toBeVisible();
		const undo = runImport( 'undo', bundleFile, ledgerFile );
		expect( undo.output.match( /^deleted: media /gm ) ?? [], undo.output ).toHaveLength( 2 );
	} );

	test( 'an image address that starts another image address does not change that other address', async ( { page } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'prefix-image', ( bundlePost ) => {
			bundlePost.content = `<!-- wp:image --><figure class="wp-block-image"><img src="${ bundlePost.cover }" alt="first picture"/></figure><!-- /wp:image -->${ bundlePost.content }`;
			bundlePost.images = [ bundlePost.cover, ...bundlePost.images ];
		} );

		const push = runImport( 'push', bundleFile, ledgerFile );

		expect( push.status, push.output ).toBe( 0 );
		await page.goto( `/blog/${ post.slug }/` );
		for ( const name of [ 'first picture', 'inline picture' ] ) {
			await expect( page.locator( 'main' ).getByRole( 'img', { name } ) ).toHaveAttribute( 'src', new RegExp( `^${ SITE }/wp-content/uploads/.+\\.png$` ) );
		}
	} );

	// The block serializer writes & in an image address as &amp;, so the download must decode it.
	test( 'an image address with two query values downloads from the real address', async ( { page } ) => {
		const imageBytes = readFileSync( path.join( __dirname, '..', '..', 'assets', 'img', 'og-cover.png' ) );
		const imageServer = createServer( ( request, response ) => {
			const isRealAddress = '/picture.png?w=1&h=2' === request.url;
			response.writeHead( isRealAddress ? 200 : 404, { 'Content-Type': 'image/png' } );
			response.end( isRealAddress ? imageBytes : '' );
		} );
		await new Promise<void>( ( resolve ) => imageServer.listen( 0, '127.0.0.1', resolve ) );
		const escapedSource = `http://127.0.0.1:${ ( imageServer.address() as AddressInfo ).port }/picture.png?w=1&amp;h=2`;
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'query-image', ( bundlePost ) => {
			pointFirstImageAt( bundlePost, escapedSource );
		} );
		try {
			const push = await runScript( [ 'push', '--bundle', bundleFile, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( push.status, push.output ).toBe( 0 );
			await page.goto( `/blog/${ post.slug }/` );
			await expect( page.locator( 'main' ).getByRole( 'img', { name: 'inline picture' } ) ).toHaveAttribute( 'src', new RegExp( `^${ SITE }/wp-content/uploads/.+/picture[^/]*\\.png$` ) );
		} finally {
			imageServer.close();
		}
	} );

	test( 'undo carries on past an item already deleted by hand and removes the rest', async ( { request } ) => {
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'deleted-by-hand' );
		const push = runImport( 'push', bundleFile, ledgerFile );
		expect( push.status, push.output ).toBe( 0 );
		const ledger = JSON.parse( readFileSync( ledgerFile, 'utf8' ) );
		runWp( [ 'post', 'delete', String( ledger.posts[ 0 ].id ), '--force' ] );

		const undo = runImport( 'undo', bundleFile, ledgerFile );

		expect( undo.status, undo.output ).toBe( 0 );
		for ( const media of ledger.media ) {
			expect( ( await request.get( media.url ) ).status(), media.url ).toBe( 404 );
		}
		expect( countTagsNamed( post.tags[ 0 ] ) ).toBe( '0' );
	} );

	// WordPress gives a post asked to be "feed" the slug "feed-2", because feed slugs are reserved.
	test( 'undo removes a post that WordPress saved under a different slug than the one asked for', () => {
		const { bundleFile, ledgerFile } = writeBundleForTest( 'reserved-slug', ( bundlePost ) => {
			bundlePost.slug = 'feed';
			bundlePost.cover = '';
			bundlePost.images = [];
			bundlePost.tags = [];
		} );
		try {
			const push = runImport( 'push', bundleFile, ledgerFile );
			expect( push.status, push.output ).toBe( 0 );
			const postId = String( JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).posts[ 0 ].id );
			expect( runWp( [ 'post', 'get', postId, '--field=post_name' ] ) ).toBe( 'feed-2' );

			const undo = runImport( 'undo', bundleFile, ledgerFile );

			expect( undo.status, undo.output ).toBe( 0 );
			expect( undo.output ).toContain( `deleted: posts ${ postId }` );
			expect( runWp( [ 'post', 'list', '--post_type=post', '--name=feed-2', '--post_status=publish,draft,trash', '--format=count' ] ) ).toBe( '0' );
		} finally {
			deletePostsWithSlug( 'feed-2' );
		}
	} );

	test( 'undo removes a trashed post whose slug is longer than the 191 characters trashing keeps', () => {
		const longSlug = `e2e-import-long-slug-${ 'a'.repeat( 174 ) }`;
		const { bundleFile, ledgerFile } = writeBundleForTest( 'long-slug', ( bundlePost ) => {
			bundlePost.slug = longSlug;
			bundlePost.cover = '';
			bundlePost.images = [];
			bundlePost.tags = [];
		} );
		const push = runImport( 'push', bundleFile, ledgerFile );
		expect( push.status, push.output ).toBe( 0 );
		const postId = String( JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).posts[ 0 ].id );
		try {
			runWp( [ 'post', 'delete', postId ] );
			expect( runWp( [ 'post', 'get', postId, '--field=post_name' ] ) ).toBe( `${ longSlug.slice( 0, 191 ) }__trashed` );

			const undo = runImport( 'undo', bundleFile, ledgerFile );

			expect( undo.status, undo.output ).toBe( 0 );
			expect( undo.output ).toContain( `deleted: posts ${ postId }` );
		} finally {
			runWp( [ 'eval', `wp_delete_post( ${ postId }, true );` ] );
		}
	} );

	// A site rebuilt at the same address hands the ledger's ids to new content.
	test( 'undo skips a ledger id that now belongs to other content, reports it and keeps it in the ledger', () => {
		const { bundleFile, ledgerFile } = writeBundleForTest( 'reused-id' );
		const push = runImport( 'push', bundleFile, ledgerFile );
		expect( push.status, push.output ).toBe( 0 );
		const madeLedger = readFileSync( ledgerFile, 'utf8' );
		const otherPostName = 'e2e-import-reused-id-other';
		const otherTagName = 'e2e-import-reused-id-other-tag';
		const otherPostId = runWp( [ 'post', 'create', `--post_name=${ otherPostName }`, '--post_title=Other post', '--post_status=publish', `--post_date=${ OLDER_THAN_SEEDED_POSTS }`, '--porcelain' ] );
		const otherMediaId = runWp( [ 'media', 'import', 'wp-content/themes/terminal-os/assets/img/og-cover.png', '--porcelain' ] );
		const otherTagId = runWp( [ 'term', 'create', 'post_tag', otherTagName, '--porcelain' ] );
		const ledger = JSON.parse( madeLedger );
		ledger.posts[ 0 ].id = Number( otherPostId );
		ledger.media[ 0 ].id = Number( otherMediaId );
		ledger.tags[ 0 ].id = Number( otherTagId );
		writeFileSync( ledgerFile, JSON.stringify( ledger ) );
		try {
			const undo = runImport( 'undo', bundleFile, ledgerFile );

			expect( undo.status, undo.output ).toBe( 1 );
			for ( const item of [ `posts ${ otherPostId }`, `media ${ otherMediaId }`, `tags ${ otherTagId }` ] ) {
				expect( undo.output ).toContain( `skipped: not ours: ${ item }` );
			}
			expect( runWp( [ 'post', 'get', otherPostId, '--field=post_name' ] ) ).toBe( otherPostName );
			expect( runWp( [ 'post', 'get', otherMediaId, '--field=post_type' ] ) ).toBe( 'attachment' );
			expect( runWp( [ 'term', 'get', 'post_tag', otherTagId, '--field=name' ] ) ).toBe( otherTagName );
			const keptLedger = JSON.parse( readFileSync( ledgerFile, 'utf8' ) );
			expect( [ keptLedger.posts, keptLedger.media, keptLedger.tags ] ).toEqual( [ ledger.posts, [ ledger.media[ 0 ] ], ledger.tags ] );
		} finally {
			// Put back the ledger push wrote, so afterEach's undo removes what push made.
			writeFileSync( ledgerFile, madeLedger );
			runWp( [ 'eval', `wp_delete_post( ${ otherPostId }, true ); wp_delete_attachment( ${ otherMediaId }, true ); wp_delete_term( ${ otherTagId }, 'post_tag' );` ] );
		}
	} );

	test( 'push with a ledger path it cannot write fails, names the path and makes nothing on the site', () => {
		const { post, bundleFile } = writeBundleForTest( 'unwritable-ledger', ( bundlePost ) => {
			bundlePost.cover = '';
			bundlePost.images = [];
			bundlePost.tags = [];
		} );
		const ledgerFile = path.join( path.dirname( bundleFile ), 'missing-folder', 'ledger.json' );
		try {
			const push = runImport( 'push', bundleFile, ledgerFile );

			expect( push.status, push.output ).toBe( 1 );
			expect( push.output ).toContain( ledgerFile );
			expect( push.output ).not.toContain( 'made:' );
			expect( runWp( [ 'post', 'list', '--post_type=post', `--name=${ post.slug }`, '--post_status=publish,draft,trash', '--format=count' ] ) ).toBe( '0' );
		} finally {
			deletePostsWithSlug( post.slug );
		}
	} );

	test( 'an image address with no file extension is uploaded with one taken from its content type', async ( { page } ) => {
		const imageBytes = readFileSync( path.join( __dirname, '..', '..', 'assets', 'img', 'og-cover.png' ) );
		const { server: imageServer, site: imageSite } = await serveFixedResponse( 200, 'image/png', imageBytes );
		const extensionlessSource = `${ imageSite }/photo?w=800`;
		const { post, bundleFile, ledgerFile } = writeBundleForTest( 'extensionless-image', ( bundlePost ) => {
			pointFirstImageAt( bundlePost, extensionlessSource );
		} );
		try {
			const push = await runScript( [ 'push', '--bundle', bundleFile, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( push.status, push.output ).toBe( 0 );
			await page.goto( `/blog/${ post.slug }/` );
			await expect( page.locator( 'main' ).getByRole( 'img', { name: 'inline picture' } ) ).toHaveAttribute( 'src', new RegExp( `^${ SITE }/wp-content/uploads/.+/photo[^/]*\\.png$` ) );
		} finally {
			imageServer.close();
		}
	} );

	test( 'undo stops and keeps the ledger when the site has no such route', async () => {
		const noRouteSite = createServer( ( request, response ) => {
			response.writeHead( 404, { 'Content-Type': 'application/json' } );
			response.end( JSON.stringify( { code: 'rest_no_route', message: 'No route was found matching the URL and request method.' } ) );
		} );
		await new Promise<void>( ( resolve ) => noRouteSite.listen( 0, '127.0.0.1', resolve ) );
		const site = `http://127.0.0.1:${ ( noRouteSite.address() as AddressInfo ).port }`;
		const ledgerFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-' ) ), 'ledger.json' );
		const ledgerText = JSON.stringify( { site, posts: [ { slug: 'e2e-import-no-route', id: 123 } ], media: [], tags: [] } );
		writeFileSync( ledgerFile, ledgerText );
		try {
			const undo = await runScript( [ 'undo', '--site', site, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( undo.status, undo.output ).not.toBe( 0 );
			expect( undo.output ).toContain( 'GET posts/123?context=edit failed: 404' );
			expect( readFileSync( ledgerFile, 'utf8' ) ).toBe( ledgerText );
		} finally {
			noRouteSite.close();
		}
	} );

	test( 'push and undo refuse a ledger made for another site and send it no request', async () => {
		const { bundleFile, ledgerFile } = writeBundleForTest( 'other-site' );
		const push = runImport( 'push', bundleFile, ledgerFile );
		expect( push.status, push.output ).toBe( 0 );
		const ledgerText = readFileSync( ledgerFile, 'utf8' );
		const { server: otherSite, site, countRequests } = await serveFixedResponse( 200, 'application/json', '[]' );
		try {
			for ( const command of [ 'undo', 'push' ] ) {
				const run = await runScript( [ command, '--site', site, '--bundle', bundleFile, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

				expect( run.status, run.output ).toBe( 1 );
				expect( run.output ).toContain( `${ ledgerFile } belongs to ${ SITE }, not ${ site }` );
			}
			expect( countRequests() ).toBe( 0 );
			expect( readFileSync( ledgerFile, 'utf8' ) ).toBe( ledgerText );
		} finally {
			otherSite.close();
		}
	} );

	test( 'undo refuses a ledger that names no site, sends no request and keeps the ledger', async () => {
		const { server: fakeSite, site, countRequests } = await serveFixedResponse( 200, 'application/json', '{}' );
		const ledgerFile = makeTempFilePath();
		const ledgerText = JSON.stringify( { posts: [ { slug: 'e2e-import-no-site', id: 123 } ], media: [], tags: [] } );
		writeFileSync( ledgerFile, ledgerText );
		try {
			const undo = await runScript( [ 'undo', '--site', site, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( undo.status, undo.output ).toBe( 1 );
			expect( undo.output ).toContain( `${ ledgerFile } belongs to no site, not ${ site }` );
			expect( countRequests() ).toBe( 0 );
			expect( readFileSync( ledgerFile, 'utf8' ) ).toBe( ledgerText );
		} finally {
			fakeSite.close();
		}
	} );

	test( 'undo names the request and its status when the site answers with an HTML error page', async () => {
		const { server: htmlErrorSite, site } = await serveFixedResponse( 404, 'text/html', '<!DOCTYPE html><html><body>Not Found</body></html>' );
		const ledgerFile = makeTempFilePath();
		const ledgerText = JSON.stringify( { site, posts: [ { slug: 'e2e-import-html-error', id: 123 } ], media: [], tags: [] } );
		writeFileSync( ledgerFile, ledgerText );
		try {
			const undo = await runScript( [ 'undo', '--site', site, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( undo.status, undo.output ).toBe( 1 );
			expect( undo.output ).toContain( 'GET posts/123?context=edit failed: 404' );
			expect( readFileSync( ledgerFile, 'utf8' ) ).toBe( ledgerText );
		} finally {
			htmlErrorSite.close();
		}
	} );

	test( 'undo with a ledger file that does not exist fails and names the file', () => {
		const ledgerFile = makeTempFilePath( 'missing-ledger.json' );

		const undo = runImport( 'undo', BUNDLE_FIXTURE, ledgerFile );

		expect( undo.status, undo.output ).toBe( 1 );
		expect( undo.output ).toContain( `No ledger file: ${ ledgerFile }` );
	} );

	test( 'push to a site that refuses the connection names the reason', async () => {
		const closedServer = createServer();
		await new Promise<void>( ( resolve ) => closedServer.listen( 0, '127.0.0.1', resolve ) );
		const site = `http://127.0.0.1:${ ( closedServer.address() as AddressInfo ).port }`;
		await new Promise( ( resolve ) => closedServer.close( resolve ) );
		const ledgerFile = makeTempFilePath();

		const push = await runScript( [ 'push', '--site', site, '--bundle', BUNDLE_FIXTURE, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

		expect( push.status, push.output ).toBe( 1 );
		expect( push.output ).toContain( 'ECONNREFUSED' );
	} );

	test( 'a tag that already exists is reused even when more than 100 other tags contain its name', () => {
		const tagName = 'e2e-import-tag-many';
		const otherTagNames = Array.from( { length: 101 }, ( _, index ) => `a-${ tagName }-${ index }` );
		const { bundleFile, ledgerFile } = writeBundleForTest( 'many-tags', ( bundlePost ) => {
			bundlePost.tags = [ tagName ];
		} );
		runWp( [ 'eval', `foreach ( ${ JSON.stringify( [ tagName, ...otherTagNames ] ) } as $name ) { wp_insert_term( $name, 'post_tag' ); }` ] );
		try {
			const push = runImport( 'push', bundleFile, ledgerFile );

			expect( push.status, push.output ).toBe( 0 );
			expect( countTagsNamed( tagName ) ).toBe( '1' );
			expect( JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).tags ).toEqual( [] );
		} finally {
			runWp( [ 'eval', `foreach ( ${ JSON.stringify( [ tagName, ...otherTagNames ] ) } as $name ) { $term = get_term_by( 'name', $name, 'post_tag' ); if ( $term ) { wp_delete_term( $term->term_id, 'post_tag' ); } }` ] );
		}
	} );
} );

const UPDATED_BODY = 'Updated body text.';

// Push the post, then rewrite the bundle the way a fixed converter would, so update has new content to send.
function pushThenChangeBundle( name: string, editPost: ( post: BundlePost ) => void = () => {} ) {
	const files = writeBundleForTest( name, editPost );
	const push = runImport( 'push', files.bundleFile, files.ledgerFile );
	expect( push.status, push.output ).toBe( 0 );
	const postId = String( JSON.parse( readFileSync( files.ledgerFile, 'utf8' ) ).posts[ 0 ].id );
	rewriteBundlePost( files.bundleFile, ( post ) => {
		post.content = post.content.replace( 'Imported body text.', UPDATED_BODY );
	} );
	return { ...files, postId };
}

function rewriteBundlePost( bundleFile: string, editPost: ( post: BundlePost ) => void ) {
	const bundle = JSON.parse( readFileSync( bundleFile, 'utf8' ) );
	editPost( bundle.posts[ 0 ] );
	writeFileSync( bundleFile, JSON.stringify( bundle ) );
}

function readPostContent( postId: string ) {
	return runWp( [ 'post', 'get', postId, '--field=post_content' ] );
}

test.describe( 'import-devto update', () => {
	test( 'rewrites the content of a post it made and keeps its id, slug, date, tags and cover', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-ours' );
		const fieldsBefore = runWp( [ 'post', 'get', postId, '--fields=ID,post_name,post_date_gmt', '--format=json' ] );
		const tagsBefore = runWp( [ 'post', 'term', 'list', postId, 'post_tag', '--field=term_id' ] );
		const coverBefore = runWp( [ 'post', 'meta', 'get', postId, '_thumbnail_id' ] );

		const update = runImport( 'update', bundleFile, ledgerFile );

		expect( update.status, update.output ).toBe( 0 );
		expect( update.output ).toContain( `updated: ${ post.slug } (post ${ postId })` );
		expect( readPostContent( postId ) ).toContain( UPDATED_BODY );
		expect( runWp( [ 'post', 'get', postId, '--fields=ID,post_name,post_date_gmt', '--format=json' ] ) ).toBe( fieldsBefore );
		expect( runWp( [ 'post', 'term', 'list', postId, 'post_tag', '--field=term_id' ] ) ).toBe( tagsBefore );
		expect( runWp( [ 'post', 'meta', 'get', postId, '_thumbnail_id' ] ) ).toBe( coverBefore );
	} );

	test( 'updates a post that WordPress saved under a different slug than the one asked for', () => {
		const { bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-reserved', ( bundlePost ) => {
			bundlePost.slug = 'feed';
			bundlePost.cover = '';
			bundlePost.images = [];
			bundlePost.tags = [];
			bundlePost.content = '<!-- wp:paragraph --><p>Imported body text.</p><!-- /wp:paragraph -->';
		} );
		try {
			expect( runWp( [ 'post', 'get', postId, '--field=post_name' ] ) ).toBe( 'feed-2' );

			const update = runImport( 'update', bundleFile, ledgerFile );

			expect( update.status, update.output ).toBe( 0 );
			expect( update.output ).toContain( `updated: feed (post ${ postId })` );
			expect( readPostContent( postId ) ).toContain( UPDATED_BODY );
		} finally {
			deletePostsWithSlug( 'feed-2' );
		}
	} );

	test( 'skips a ledger id whose post now has another slug, reports it and leaves its content', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-not-ours' );
		runWp( [ 'post', 'update', postId, '--post_name=e2e-import-update-someone-else' ] );
		const contentBefore = readPostContent( postId );
		try {
			const update = runImport( 'update', bundleFile, ledgerFile );

			expect( update.status, update.output ).toBe( 1 );
			expect( update.output ).toContain( `skipped: not ours: ${ post.slug }` );
			expect( readPostContent( postId ) ).toBe( contentBefore );
		} finally {
			runWp( [ 'post', 'update', postId, `--post_name=${ post.slug }` ] );
		}
	} );

	test( 'skips a post that is in the trash, reports it and leaves its content', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-in-trash' );
		runWp( [ 'post', 'delete', postId ] );
		const contentBefore = readPostContent( postId );

		const update = runImport( 'update', bundleFile, ledgerFile );

		expect( update.status, update.output ).toBe( 1 );
		expect( update.output ).toContain( `skipped: in trash: ${ post.slug }` );
		expect( readPostContent( postId ) ).toBe( contentBefore );
		expect( runWp( [ 'post', 'get', postId, '--field=post_status' ] ) ).toBe( 'trash' );
	} );

	test( 'skips a post that was deleted from the site and reports it', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-gone' );
		runWp( [ 'post', 'delete', postId, '--force' ] );

		const update = runImport( 'update', bundleFile, ledgerFile );

		expect( update.status, update.output ).toBe( 1 );
		expect( update.output ).toContain( `skipped: gone: ${ post.slug }` );
		expect( runWp( [ 'post', 'list', '--post_type=post', `--name=${ post.slug }`, '--format=count' ] ) ).toBe( '0' );
	} );

	test( 'skips a ledger post the bundle no longer has, reports it and leaves its content', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-not-in-bundle' );
		rewriteBundlePost( bundleFile, ( bundlePost ) => {
			bundlePost.slug = 'e2e-import-update-renamed';
		} );
		const contentBefore = readPostContent( postId );

		const update = runImport( 'update', bundleFile, ledgerFile );

		expect( update.status, update.output ).toBe( 1 );
		expect( update.output ).toContain( `skipped: not in bundle: ${ post.slug }` );
		expect( readPostContent( postId ) ).toBe( contentBefore );
		expect( runWp( [ 'post', 'list', '--post_type=post', '--name=e2e-import-update-renamed', '--format=count' ] ) ).toBe( '0' );
	} );

	test( 'leaves a bundle post the ledger does not name and makes no post', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-not-in-ledger' );
		const madeLedger = readFileSync( ledgerFile, 'utf8' );
		writeFileSync( ledgerFile, JSON.stringify( { ...JSON.parse( madeLedger ), posts: [] } ) );
		const contentBefore = readPostContent( postId );
		try {
			const update = runImport( 'update', bundleFile, ledgerFile );

			expect( update.status, update.output ).toBe( 0 );
			expect( update.output ).not.toContain( 'updated:' );
			expect( readPostContent( postId ) ).toBe( contentBefore );
			expect( runWp( [ 'post', 'list', '--post_type=post', `--name=${ post.slug }`, '--format=count' ] ) ).toBe( '1' );
		} finally {
			// Put back the ledger push wrote, so afterEach's undo removes what push made.
			writeFileSync( ledgerFile, madeLedger );
		}
	} );

	test( 'a second run updates the post again and leaves the same content', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-twice' );
		const firstUpdate = runImport( 'update', bundleFile, ledgerFile );
		expect( firstUpdate.status, firstUpdate.output ).toBe( 0 );
		const contentAfterFirstRun = readPostContent( postId );

		const secondUpdate = runImport( 'update', bundleFile, ledgerFile );

		expect( secondUpdate.status, secondUpdate.output ).toBe( 0 );
		expect( secondUpdate.output ).toContain( `updated: ${ post.slug } (post ${ postId })` );
		expect( readPostContent( postId ) ).toBe( contentAfterFirstRun );
	} );

	test( 'uploads a new image in the content once, records it, and reuses the images already uploaded', async ( { page } ) => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-new-image' );
		const mediaBefore = JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).media;
		const newImage = `${ SITE }/wp-content/themes/terminal-os/assets/img/og-cover.png?update=1`;
		rewriteBundlePost( bundleFile, ( bundlePost ) => {
			bundlePost.content += `<!-- wp:image --><figure class="wp-block-image"><img src="${ newImage }" alt="new picture"/></figure><!-- /wp:image -->`;
			bundlePost.images = [ ...bundlePost.images, newImage ];
		} );

		for ( let run = 1; run <= 2; run++ ) {
			const update = runImport( 'update', bundleFile, ledgerFile );
			expect( update.status, update.output ).toBe( 0 );
			const media = JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).media;
			expect( media.slice( 0, mediaBefore.length ), `run ${ run }` ).toEqual( mediaBefore );
			expect( media.map( ( entry: { source: string } ) => entry.source ).slice( mediaBefore.length ), `run ${ run }` ).toEqual( [ newImage ] );
		}
		expect( readPostContent( postId ) ).not.toContain( 'assets/img/og-cover.png' );
		await page.goto( `/blog/${ post.slug }/` );
		for ( const name of [ 'inline picture', 'new picture' ] ) {
			await expect( page.locator( 'main' ).getByRole( 'img', { name } ) ).toHaveAttribute( 'src', new RegExp( `^${ SITE }/wp-content/uploads/.+\\.png$` ) );
		}
	} );

	test( 'uploads an image again when it was deleted from the media library', async ( { page } ) => {
		const { post, bundleFile, ledgerFile } = pushThenChangeBundle( 'update-deleted-image' );
		const [ coverBefore, inlineBefore ] = JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).media;
		expect( inlineBefore.source ).toBe( post.images[ 0 ] );
		runWp( [ 'post', 'delete', String( inlineBefore.id ), '--force' ] );

		const update = runImport( 'update', bundleFile, ledgerFile );

		expect( update.status, update.output ).toBe( 0 );
		const media = JSON.parse( readFileSync( ledgerFile, 'utf8' ) ).media;
		expect( media ).toEqual( [ coverBefore, { source: inlineBefore.source, id: expect.any( Number ), url: expect.any( String ) } ] );
		expect( media[ 1 ].id ).not.toBe( inlineBefore.id );
		await page.goto( `/blog/${ post.slug }/` );
		const image = page.locator( 'main' ).getByRole( 'img', { name: 'inline picture' } );
		await expect( image ).toHaveAttribute( 'src', media[ 1 ].url );
		expect( ( await page.request.get( media[ 1 ].url ) ).status() ).toBe( 200 );
	} );

	test( 'updates a post after its image was rotated in the media library', () => {
		test.setTimeout( 60_000 );
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-rotated-image' );
		const ledgerBefore = JSON.parse( readFileSync( ledgerFile, 'utf8' ) );
		const inline = ledgerBefore.media[ 1 ];
		try {
			runWp( [ 'eval', `require_once ABSPATH . 'wp-admin/includes/image-edit.php'; $_REQUEST = array( 'target' => 'all', 'history' => wp_slash( '[{"r":90}]' ) ); wp_save_image( ${ inline.id } );` ] );
			const rotatedUrl = runWp( [ 'eval', `echo wp_get_attachment_url( ${ inline.id } );` ] );
			expect( rotatedUrl ).toMatch( /-e\d{13,}\.png$/ );

			const update = runImport( 'update', bundleFile, ledgerFile );

			expect( update.status, update.output ).toBe( 0 );
			expect( update.output ).toContain( `updated: ${ post.slug } (post ${ postId })` );
			expect( readPostContent( postId ) ).toContain( UPDATED_BODY );
			expect( JSON.parse( readFileSync( ledgerFile, 'utf8' ) ) ).toEqual( ledgerBefore );
		} finally {
			// Undo sees a renamed file as not ours and keeps it.
			runWp( [ 'post', 'delete', String( inline.id ), '--force' ] );
		}
	} );

	test( 'skips a post whose ledger image id now belongs to another file, reports it and leaves its content', () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-other-image' );
		const contentBefore = readPostContent( postId );
		const originalLedger = readFileSync( ledgerFile, 'utf8' );
		const ledger = JSON.parse( originalLedger );
		ledger.media[ 1 ].id = ledger.media[ 0 ].id;
		writeFileSync( ledgerFile, JSON.stringify( ledger ) );
		try {
			const update = runImport( 'update', bundleFile, ledgerFile );

			expect( update.status, update.output ).toBe( 1 );
			expect( update.output ).toContain( `skipped: image not ours: ${ post.slug }` );
			expect( readPostContent( postId ) ).toBe( contentBefore );
			expect( JSON.parse( readFileSync( ledgerFile, 'utf8' ) ) ).toEqual( ledger );
		} finally {
			writeFileSync( ledgerFile, originalLedger );
		}
	} );

	test( 'update with a ledger file it cannot write fails before it downloads or uploads a new image', async () => {
		const { post, bundleFile, ledgerFile, postId } = pushThenChangeBundle( 'update-readonly-ledger' );
		const { server: imageServer, site: imageSite, countRequests } = await serveFixedResponse( 200, 'image/png', readFileSync( path.join( __dirname, '..', '..', 'assets', 'img', 'og-cover.png' ) ) );
		const newImage = `${ imageSite }/new.png`;
		rewriteBundlePost( bundleFile, ( bundlePost ) => {
			bundlePost.content += `<!-- wp:image --><figure class="wp-block-image"><img src="${ newImage }" alt="new picture"/></figure><!-- /wp:image -->`;
			bundlePost.images = [ ...bundlePost.images, newImage ];
		} );
		const contentBefore = readPostContent( postId );
		chmodSync( ledgerFile, 0o444 );
		try {
			const update = await runScript( [ 'update', '--bundle', bundleFile, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( update.status, update.output ).toBe( 1 );
			expect( update.output ).toContain( 'EACCES' );
			expect( update.output ).not.toContain( `updated: ${ post.slug }` );
			expect( countRequests() ).toBe( 0 );
			expect( readPostContent( postId ) ).toBe( contentBefore );
		} finally {
			chmodSync( ledgerFile, 0o644 );
			imageServer.close();
		}
	} );

	test( 'update with a ledger file that does not exist fails, names the file and sends no request', async () => {
		const { server: fakeSite, site, countRequests } = await serveFixedResponse( 200, 'application/json', '{}' );
		const ledgerFile = makeTempFilePath( 'missing-ledger.json' );
		try {
			const update = await runScript( [ 'update', '--site', site, '--bundle', BUNDLE_FIXTURE, '--ledger', ledgerFile ], { WP_APP_PASSWORD: appPassword } );

			expect( update.status, update.output ).toBe( 1 );
			expect( update.output ).toContain( `No ledger file: ${ ledgerFile }` );
			expect( countRequests() ).toBe( 0 );
			expect( existsSync( ledgerFile ) ).toBe( false );
		} finally {
			fakeSite.close();
		}
	} );
} );

const DEVTO_USER = 'e2e-devto-user';
const ARTICLE_FIXTURE = path.join( __dirname, 'fixtures', 'devto-article.json' );
const BUNDLED_SLUGS = [ 'e2e-bundle-post', 'e2e-bundle-second' ];
const CODE_TEXT = 'echo "<b>hi</b>"\n\t# tab-indented line\n\nls -la\n';

type DevtoArticle = { id: number; slug: string; title: string; tag_list: string };

// One article per list page, so the bundle must read past page 1 to find the second.
// The first article reads are refused with 429, as dev.to does after a burst of reads.
async function serveDevtoApi( articles: DevtoArticle[], rateLimitedReads: number ) {
	let articleReads = 0;
	const server = createServer( ( request, response ) => {
		const url = new URL( request.url ?? '/', 'http://127.0.0.1' );
		if ( '/articles' !== url.pathname && ++articleReads <= rateLimitedReads ) {
			response.writeHead( 429, { 'Content-Type': 'application/json', 'Retry-After': '1' } );
			response.end( JSON.stringify( { error: 'Retry later' } ) );
			return;
		}
		let body: unknown = null;
		if ( '/articles' === url.pathname ) {
			const article = articles[ Number( url.searchParams.get( 'page' ) ?? 1 ) - 1 ];
			body = article && DEVTO_USER === url.searchParams.get( 'username' ) ? [ { id: article.id, slug: article.slug } ] : [];
		} else {
			body = articles.find( ( article ) => `/articles/${ article.id }` === url.pathname ) ?? null;
		}
		response.writeHead( body ? 200 : 404, { 'Content-Type': 'application/json' } );
		response.end( JSON.stringify( body ?? { error: 'not found' } ) );
	} );
	await new Promise<void>( ( resolve ) => server.listen( 0, '127.0.0.1', resolve ) );
	return { server, api: `http://127.0.0.1:${ ( server.address() as AddressInfo ).port }`, countArticleReads: () => articleReads };
}

function readArticleFixture(): DevtoArticle {
	return JSON.parse( readFileSync( ARTICLE_FIXTURE, 'utf8' ) );
}

test.describe( 'import-devto bundle', () => {
	let server: Server;
	let bundleRun = { status: null as number | null, output: '' };
	let pushRun = { status: null as number | null, output: '' };
	let bundleText = '';
	let ledgerFile = '';
	let bundleFile = '';

	test.beforeAll( async () => {
		test.setTimeout( 180_000 );
		const article = readArticleFixture();
		const second = { ...article, id: article.id + 1, slug: 'e2e-bundle-second-k3p9', title: 'e2e bundled second post', tag_list: 'e2e-bundle-tag' };
		const devto = await serveDevtoApi( [ article, second ], 1 );
		server = devto.server;
		const folder = mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) );
		bundleFile = path.join( folder, 'bundle.json' );
		ledgerFile = path.join( folder, 'ledger.json' );
		BUNDLED_SLUGS.forEach( deletePostsWithSlug );

		bundleRun = await runBundle( [ '--devto-user', DEVTO_USER, '--api', devto.api, '--bundle', bundleFile ] );
		bundleText = existsSync( bundleFile ) ? readFileSync( bundleFile, 'utf8' ) : '';
		if ( 0 === bundleRun.status ) {
			pushRun = runImport( 'push', bundleFile, ledgerFile );
		}
	} );

	test.afterAll( () => {
		server?.close();
		if ( existsSync( ledgerFile ) ) {
			runImport( 'undo', bundleFile, ledgerFile );
		}
	} );

	test( 'reads every page of the dev.to list, waits out a rate limit, and names each post by its slug without the dev.to suffix', () => {
		expect( bundleRun.status, bundleRun.output ).toBe( 0 );
		for ( const slug of BUNDLED_SLUGS ) {
			expect( bundleRun.output ).toContain( `bundled: ${ slug }\n` );
		}
		expect( pushRun.status, pushRun.output ).toBe( 0 );
	} );

	test( 'turns the article into paragraph, heading, list, code, image, table and quote blocks', async ( { page } ) => {
		const content = runWp( [ 'post', 'list', '--post_type=post', `--name=${ BUNDLED_SLUGS[ 0 ] }`, '--field=post_content' ] );
		for ( const block of [ 'paragraph', 'heading', 'list', 'code', 'image', 'table', 'quote' ] ) {
			expect( content, block ).toContain( `<!-- wp:${ block } ` );
		}

		await page.goto( `/blog/${ BUNDLED_SLUGS[ 0 ] }/` );
		const main = page.locator( 'main' );
		await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'e2e bundled post' );
		await expect( main.locator( 'time' ) ).toHaveAttribute( 'datetime', /^2024-06-07T08:09:10/ );
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveAttribute( 'content', 'A dev.to article turned into blocks by the bundle command.' );
		for ( const tag of [ 'e2e-bundle-tag', 'e2e-bundle-extra' ] ) {
			await expect( main.getByRole( 'link', { name: tag, exact: true } ) ).toBeVisible();
		}
		expect( await main.locator( 'pre.wp-block-code' ).textContent() ).toBe( CODE_TEXT );
		await expect( main.locator( 'pre.wp-block-code span' ), 'dev.to syntax colour spans' ).toHaveCount( 0 );
		await expect( main.locator( 'p:empty' ), 'empty paragraphs' ).toHaveCount( 0 );
		await expect( main.locator( 'figure.wp-block-table td' ) ).toHaveText( [ 'apples', '3' ] );
		await expect( main.locator( 'blockquote.wp-block-quote' ) ).toHaveText( 'A quoted line.' );
		await expect( main.locator( 'li:not(:has(ul))' ) ).toHaveText( [ 'first item', 'second item', 'bold item', 'child', 'Line one line two', /^\s*loose text\s*loose code\s*$/, 'two words', 'step one', 'step two' ] );
		await expect( main.locator( 'li br' ), 'line breaks inside list items' ).toHaveCount( 0 );
		expect( content ).not.toMatch( /<li>\s*<br|<br\s*\/?>\s*(<\/li>|<ul)/ );
		expect( await main.locator( 'li:has(> ul)' ).evaluate( ( item ) => item.firstChild?.textContent?.trim() ) ).toBe( 'parent' );
		for ( const image of [ main.locator( 'figure.wp-block-post-featured-image img' ), main.getByRole( 'img', { name: 'inline picture' } ) ] ) {
			await expect( image ).toHaveAttribute( 'src', new RegExp( `^${ SITE }/wp-content/uploads/.+\\.png$` ) );
		}
	} );

	test( 'drops the dev.to code panel, so its fullscreen button text never shows', async ( { page } ) => {
		await page.goto( `/blog/${ BUNDLED_SLUGS[ 0 ] }/` );
		await expect( page.locator( 'main pre.wp-block-code' ) ).toBeVisible();
		await expect( page.locator( 'main' ) ).not.toContainText( 'fullscreen mode' );
		expect( bundleText ).not.toContain( 'fullscreen' );
	} );

	test( 'drops the empty anchor dev.to puts inside each heading', async ( { page } ) => {
		await page.goto( `/blog/${ BUNDLED_SLUGS[ 0 ] }/` );
		const heading = page.locator( 'main' ).getByRole( 'heading', { level: 2, name: 'First heading' } );
		await expect( heading ).toBeVisible();
		await expect( heading.locator( 'a' ) ).toHaveCount( 0 );
	} );

	test( 'drops the link dev.to wraps around each image', async ( { page } ) => {
		await page.goto( `/blog/${ BUNDLED_SLUGS[ 0 ] }/` );
		const image = page.getByRole( 'img', { name: 'inline picture', exact: true } );
		await expect( page.locator( 'main' ).locator( image ) ).toBeVisible();
		await expect( page.locator( 'main a' ).filter( { has: image } ) ).toHaveCount( 0 );
	} );

	test( 'swaps resized media2.dev.to image addresses for the original image address', () => {
		expect( bundleText ).toContain( 'http://localhost:8888/wp-content/themes/terminal-os/assets/img/og-cover.png?inline=1' );
		expect( bundleText ).not.toContain( 'media2.dev.to' );
	} );
} );

test( 'bundle gives up after 5 rate-limited tries, names the refused address and writes no bundle', async () => {
	test.setTimeout( 60_000 );
	const article = readArticleFixture();
	const devto = await serveDevtoApi( [ article ], Infinity );
	const bundleFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) ), 'bundle.json' );
	try {
		const run = await runBundle( [ '--devto-user', DEVTO_USER, '--api', devto.api, '--bundle', bundleFile ] );

		expect( run.status, run.output ).not.toBe( 0 );
		expect( run.output ).toContain( `dev.to request failed (429): ${ devto.api }/articles/${ article.id }` );
		expect( devto.countArticleReads() ).toBe( 5 );
		expect( existsSync( bundleFile ) ).toBe( false );
	} finally {
		devto.server.close();
	}
} );

test( 'bundle fails and writes no bundle when two dev.to articles would get the same post slug', async () => {
	test.setTimeout( 90_000 );
	const article = readArticleFixture();
	const twin = { ...article, id: article.id + 1, slug: 'e2e-bundle-post-b8m4' };
	const devto = await serveDevtoApi( [ article, twin ], 0 );
	const bundleFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) ), 'bundle.json' );
	try {
		const run = await runBundle( [ '--devto-user', DEVTO_USER, '--api', devto.api, '--bundle', bundleFile ] );

		expect( run.status, run.output ).not.toBe( 0 );
		expect( run.output ).toContain( `Two dev.to articles get the post slug e2e-bundle-post: ${ article.slug } and ${ twin.slug }` );
		expect( existsSync( bundleFile ) ).toBe( false );
	} finally {
		devto.server.close();
	}
} );

test( 'bundle and push import an article that has no cover image', async ( { page } ) => {
	test.setTimeout( 120_000 );
	const article = { ...readArticleFixture(), slug: 'e2e-bundle-no-cover-q5w1', cover_image: null };
	const devto = await serveDevtoApi( [ article ], 0 );
	const folder = mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) );
	const bundleFile = path.join( folder, 'bundle.json' );
	const ledgerFile = path.join( folder, 'ledger.json' );
	deletePostsWithSlug( 'e2e-bundle-no-cover' );
	try {
		const bundleRun = await runBundle( [ '--devto-user', DEVTO_USER, '--api', devto.api, '--bundle', bundleFile ] );
		expect( bundleRun.status, bundleRun.output ).toBe( 0 );

		const push = runImport( 'push', bundleFile, ledgerFile );

		expect( push.status, push.output ).toBe( 0 );
		await page.goto( '/blog/e2e-bundle-no-cover/' );
		await expect( page.locator( 'main' ).getByRole( 'heading', { level: 1 } ) ).toHaveText( 'e2e bundled post' );
		await expect( page.locator( 'main figure.wp-block-post-featured-image img' ) ).toHaveCount( 0 );
	} finally {
		devto.server.close();
		if ( existsSync( ledgerFile ) ) {
			runImport( 'undo', bundleFile, ledgerFile );
		}
	}
} );

test( 'bundle exits with an error when the WordPress login fails', async () => {
	test.setTimeout( 60_000 );
	const devto = await serveDevtoApi( [ readArticleFixture() ], 0 );
	const bundleFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) ), 'bundle.json' );
	try {
		const run = await runScript( [ 'bundle', '--devto-user', DEVTO_USER, '--api', devto.api, '--bundle', bundleFile ], { WP_PASSWORD: 'wrong-password' } );

		expect( run.status, run.output ).not.toBe( 0 );
		expect( run.output ).toContain( `Login failed for admin on ${ SITE }` );
		expect( existsSync( bundleFile ) ).toBe( false );
	} finally {
		devto.server.close();
	}
} );

test( 'bundle fails and writes no bundle when the dev.to user has no articles', async () => {
	const devto = await serveDevtoApi( [ readArticleFixture() ], 0 );
	const bundleFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) ), 'bundle.json' );
	try {
		const run = await runBundle( [ '--devto-user', 'e2e-devto-nobody', '--api', devto.api, '--bundle', bundleFile ] );

		expect( run.status, run.output ).not.toBe( 0 );
		expect( run.output ).toContain( 'No dev.to articles found for e2e-devto-nobody' );
		expect( existsSync( bundleFile ) ).toBe( false );
	} finally {
		devto.server.close();
	}
} );

test( 'bundle stops with an error naming the address when dev.to never answers', async () => {
	test.setTimeout( 90_000 );
	const silentServer = createServer( () => {} );
	await new Promise<void>( ( resolve ) => silentServer.listen( 0, '127.0.0.1', resolve ) );
	const api = `http://127.0.0.1:${ ( silentServer.address() as AddressInfo ).port }`;
	const bundleFile = path.join( mkdtempSync( path.join( tmpdir(), 'import-devto-bundle-' ) ), 'bundle.json' );
	try {
		const run = await runBundle( [ '--devto-user', DEVTO_USER, '--api', api, '--bundle', bundleFile ] );

		expect( run.status, run.output ).not.toBe( 0 );
		expect( run.output ).toContain( `Request timed out: ${ api }/articles?username=${ DEVTO_USER }` );
		expect( existsSync( bundleFile ) ).toBe( false );
	} finally {
		silentServer.closeAllConnections();
		silentServer.close();
	}
} );
