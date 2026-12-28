import { test, expect } from '@playwright/test';
import { runWp, runWpWithWarnings } from './wp-cli';
import { deleteSamplePost } from './global-setup';

// These tests change the shared site, so playwright.config.ts runs them alone, before every other spec.
test.describe.configure( { mode: 'serial' } );

const SEED_FILE = 'wp-content/themes/terminal-os/bin/seed-content.php';

function runSeed() {
	return runWp( [ 'eval-file', SEED_FILE ] );
}

function runSeedWithWarnings() {
	return runWpWithWarnings( [ 'eval-file', SEED_FILE ] );
}

// WP-CLI's 'any' skips drafts when it looks up a slug.
const EVERY_LIVE_STATUS = 'publish,future,draft,pending,private';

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
		expect( listPageIds( EVERY_LIVE_STATUS, 'home' ) ).toEqual( [] );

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
		const homeIdsAfterFirstRun = listPageIds( EVERY_LIVE_STATUS, 'home' );

		const output = runSeed();

		expect( output ).not.toContain( 'Front page left as is' );

		expect( listPageIds( EVERY_LIVE_STATUS, 'home' ) ).toEqual( homeIdsAfterFirstRun );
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
			for ( const duplicateId of listPageIds( EVERY_LIVE_STATUS, 'home' ).filter( ( id ) => id !== homeId ) ) {
				runWp( [ 'post', 'delete', String( duplicateId ), '--force' ] );
			}
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
		}
	} );

	test( '(e) a re-run keeps a front page chosen by hand', () => {
		const homeId = findHomeId();
		const otherId = runWp( [ 'post', 'create', '--post_type=page', '--post_status=publish', '--post_title=Other front', '--porcelain' ] );
		try {
			runWp( [ 'option', 'update', 'page_on_front', otherId ] );

			const output = runSeed();

			expect( readOption( 'page_on_front' ) ).toBe( otherId );
			expect( output ).toContain( 'Front page left as is' );
		} finally {
			runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
			runWp( [ 'post', 'delete', otherId, '--force' ] );
		}
	} );

	test( '(g) a re-run that recreates Home keeps a page picked as the front page', () => {
		const originalHomeId = String( findHomeId() );
		const originalContent = runWp( [ 'post', 'get', originalHomeId, '--field=post_content' ] );
		const landingId = runWp( [ 'post', 'create', '--post_type=page', '--post_status=publish', '--post_title=Landing', '--porcelain' ] );
		try {
			runWp( [ 'option', 'update', 'page_on_front', landingId ] );
			runWp( [ 'post', 'delete', originalHomeId, '--force' ] );

			const output = runSeed();

			expect( listPageIds( 'publish', 'home' ) ).toHaveLength( 1 );
			expect( readOption( 'show_on_front' ) ).toBe( 'page' );
			expect( readOption( 'page_on_front' ) ).toBe( landingId );
			expect( output ).toContain( 'Front page left as is' );
		} finally {
			for ( const homeId of listPageIds( 'publish', 'home' ) ) {
				runWp( [ 'post', 'update', String( homeId ), `--post_content=${ originalContent }` ] );
				runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
			}
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'post', 'delete', landingId, '--force' ] );
		}
	} );

	test( '(h) a re-run that recreates Home keeps a private page picked as the front page', () => {
		const originalHomeId = String( findHomeId() );
		const originalContent = runWp( [ 'post', 'get', originalHomeId, '--field=post_content' ] );
		const privateLandingId = runWp( [ 'post', 'create', '--post_type=page', '--post_status=private', '--post_title=Private landing', '--porcelain' ] );
		try {
			runWp( [ 'option', 'update', 'page_on_front', privateLandingId ] );
			runWp( [ 'post', 'delete', originalHomeId, '--force' ] );

			const output = runSeed();

			expect( listPageIds( 'publish', 'home' ) ).toHaveLength( 1 );
			expect( readOption( 'show_on_front' ) ).toBe( 'page' );
			expect( readOption( 'page_on_front' ) ).toBe( privateLandingId );
			expect( output ).toContain( 'Front page left as is' );
		} finally {
			for ( const homeId of listPageIds( 'publish', 'home' ) ) {
				runWp( [ 'post', 'update', String( homeId ), `--post_content=${ originalContent }` ] );
				runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
			}
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'post', 'delete', privateLandingId, '--force' ] );
		}
	} );

	test( '(f) a re-run never makes a draft Home page the front page', () => {
		const homeId = String( findHomeId() );
		try {
			runWp( [ 'post', 'update', homeId, '--post_status=draft' ] );
			runWp( [ 'option', 'update', 'show_on_front', 'posts' ] );

			runSeed();

			expect( readOption( 'show_on_front' ) ).toBe( 'posts' );
		} finally {
			runWp( [ 'post', 'update', homeId, '--post_status=publish' ] );
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'option', 'update', 'page_on_front', homeId ] );
		}
	} );
} );

test.describe( 'seed-content.php Blog posts page', () => {
	const SAVED_BLOG_SLUG_PREFIX = 'e2e-saved-blog-';
	let savedBlogIds: number[] = [];
	let savedPostsPageId = '0';

	// Move the dev site's own blog pages aside, so the deletes below only ever hit pages these tests made.
	test.beforeAll( () => {
		savedPostsPageId = readOption( 'page_for_posts' );
		savedBlogIds = listPageIds( EVERY_LIVE_STATUS, 'blog' );
		for ( const blogId of savedBlogIds ) {
			runWp( [ 'post', 'update', String( blogId ), `--post_name=${ SAVED_BLOG_SLUG_PREFIX }${ blogId }` ] );
		}
	} );

	test.afterAll( () => {
		deleteBlogPages();
		for ( const blogId of savedBlogIds ) {
			runWp( [ 'post', 'update', String( blogId ), '--post_name=blog' ] );
		}
		runWp( [ 'option', 'update', 'page_for_posts', savedPostsPageId ] );
	} );

	function deleteBlogPages() {
		for ( const blogId of listPageIds( EVERY_LIVE_STATUS, 'blog' ) ) {
			runWp( [ 'post', 'delete', String( blogId ), '--force' ] );
		}
	}

	test( 'the dev site blog page is moved aside, not deleted', () => {
		for ( const blogId of savedBlogIds ) {
			expect( listPageIds( EVERY_LIVE_STATUS, `${ SAVED_BLOG_SLUG_PREFIX }${ blogId }` ) ).toEqual( [ blogId ] );
		}
	} );

	test( '(m) a run warns and picks no Posts page when the blog page is a draft', () => {
		deleteBlogPages();
		const draftBlogId = runWp( [ 'post', 'create', '--post_type=page', '--post_status=draft', '--post_name=blog', '--post_title=Blog', '--porcelain' ] );
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );

		const output = runSeedWithWarnings();

		expect( readOption( 'page_for_posts' ) ).toBe( '0' );
		expect( output ).toContain( `Posts page not set: /blog/ (ID ${ draftBlogId }) is not published` );
	} );

	test( '(n) a run skips a media file with slug blog instead of picking it', () => {
		deleteBlogPages();
		const mediaId = runWp( [ 'post', 'create', '--post_type=attachment', '--post_status=inherit', '--post_name=blog', '--post_title=blog', '--porcelain' ] );
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );
		try {
			const output = runSeedWithWarnings();

			expect( readOption( 'page_for_posts' ) ).toBe( '0' );
			expect( output ).toContain( `Skipped page /blog/: media file ID ${ mediaId } uses that slug` );
		} finally {
			runWp( [ 'post', 'delete', mediaId, '--force' ] );
		}
	} );

	test( '(i) with no Posts page picked, a run creates Blog and picks it', () => {
		deleteBlogPages();
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );

		runSeed();

		const blogIds = listPageIds( 'publish', 'blog' );
		expect( blogIds ).toHaveLength( 1 );
		expect( Number( readOption( 'page_for_posts' ) ) ).toBe( blogIds[ 0 ] );
	} );

	test( '(j) with no Posts page picked, a run reuses a published blog page', () => {
		deleteBlogPages();
		const ownBlogId = Number( runWp( [ 'post', 'create', '--post_type=page', '--post_status=publish', '--post_name=blog', '--post_title=Blog', '--porcelain' ] ) );
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );

		runSeed();

		expect( listPageIds( EVERY_LIVE_STATUS, 'blog' ) ).toEqual( [ ownBlogId ] );
		expect( Number( readOption( 'page_for_posts' ) ) ).toBe( ownBlogId );
	} );

	test( '(l) with latest posts on the front page, a run picks no Posts page', () => {
		const homeId = findHomeId();
		deleteBlogPages();
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );
		try {
			runWp( [ 'option', 'update', 'show_on_front', 'posts' ] );

			const output = runSeed();

			expect( readOption( 'page_for_posts' ) ).toBe( '0' );
			expect( output ).toContain( 'Posts page skipped' );
		} finally {
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'option', 'update', 'page_on_front', String( homeId ) ] );
			runSeed();
		}
	} );

	test( '(k) a run keeps a Posts page picked by hand', () => {
		deleteBlogPages();
		runWp( [ 'option', 'update', 'page_for_posts', '0' ] );
		runSeed();
		const [ blogId ] = listPageIds( 'publish', 'blog' );
		expect( Number( readOption( 'page_for_posts' ) ), 'Blog is the Posts page before the test' ).toBe( blogId );
		const otherId = runWp( [ 'post', 'create', '--post_type=page', '--post_status=publish', '--post_title=Writing', '--porcelain' ] );
		try {
			runWp( [ 'option', 'update', 'page_for_posts', otherId ] );

			const output = runSeed();

			expect( readOption( 'page_for_posts' ) ).toBe( otherId );
			expect( output ).toContain( 'Posts page left as is' );
		} finally {
			runWp( [ 'option', 'update', 'page_for_posts', String( blogId ) ] );
			runWp( [ 'post', 'delete', otherId, '--force' ] );
		}
	} );
} );

test.describe( 'global setup sample post cleanup', () => {
	function createHelloWorldPost( title: string, extraArgs: string[] = [] ) {
		return runWp( [ 'post', 'create', '--post_status=publish', '--post_name=hello-world', `--post_title=${ title }`, ...extraArgs, '--porcelain' ] );
	}

	function postExists( postId: string ) {
		return runWp( [ 'post', 'list', '--post_type=post', '--post_status=any', `--post__in=${ postId }`, '--field=ID' ] ) === postId;
	}

	test( 'deletes the untouched core sample post', () => {
		const sampleId = createHelloWorldPost( 'Hello world!' );

		runWp( [ 'eval', deleteSamplePost ] );

		expect( postExists( sampleId ) ).toBe( false );
	} );

	for ( const { name, title, extraArgs } of [
		{ name: 'a retitled post', title: 'My own hello world', extraArgs: [] },
		{ name: 'an edited sample post', title: 'Hello world!', extraArgs: [ '--post_date=2020-01-01 00:00:00' ] },
	] ) {
		test( `keeps ${ name } with slug hello-world`, () => {
			const postId = createHelloWorldPost( title, extraArgs );
			try {
				runWp( [ 'post', 'update', postId, '--post_content=edited by hand' ] );

				runWp( [ 'eval', deleteSamplePost ] );

				expect( postExists( postId ) ).toBe( true );
			} finally {
				if ( postExists( postId ) ) {
					runWp( [ 'post', 'delete', postId, '--force' ] );
				}
			}
		} );
	}
} );

test.describe( 'latest posts front page', () => {
	test( 'lists the posts instead of one post body', async ( { page } ) => {
		const postId = runWp( [ 'post', 'create', '--post_status=publish', '--post_title=Front list probe', '--porcelain' ] );
		try {
			runWp( [ 'option', 'update', 'show_on_front', 'posts' ] );

			await page.goto( '/' );

			await expect( page.getByRole( 'main' ).getByRole( 'link', { name: 'Front list probe' } ) ).toBeVisible();
		} finally {
			runWp( [ 'option', 'update', 'show_on_front', 'page' ] );
			runWp( [ 'post', 'delete', postId, '--force' ] );
		}
	} );
} );
