import { test, expect } from '@playwright/test';

const SITE_URL = 'https://dhrupo.dev/';

test.describe( 'home page head', () => {
	test( 'has exactly one canonical, pointing at the live site', async ( { page } ) => {
		await page.goto( '/' );

		const canonical = page.locator( 'link[rel="canonical"]' );
		await expect( canonical ).toHaveCount( 1 );
		await expect( canonical ).toHaveAttribute( 'href', SITE_URL );
	} );

	test( 'has Open Graph tags for a profile', async ( { page } ) => {
		await page.goto( '/' );

		const og = ( property: string ) => page.locator( `meta[property="og:${ property }"]` );
		await expect( og( 'title' ) ).toHaveAttribute( 'content', 'Niluthpal Purkayastha (dhrupo) — Senior Software Engineer' );
		await expect( og( 'description' ) ).toHaveAttribute( 'content', /700K\+ sites/ );
		await expect( og( 'url' ) ).toHaveAttribute( 'content', SITE_URL );
		await expect( og( 'type' ) ).toHaveAttribute( 'content', 'profile' );
		await expect( og( 'image:width' ) ).toHaveAttribute( 'content', '1200' );
		await expect( og( 'image:height' ) ).toHaveAttribute( 'content', '630' );
		await expect( page.locator( 'meta[name="twitter:card"]' ) ).toHaveAttribute( 'content', 'summary_large_image' );
	} );

	// Facebook, LinkedIn, X and Slack drop SVG share images, so the card must be a raster file.
	test( 'og:image is a 1200x630 PNG', async ( { page, request } ) => {
		await page.goto( '/' );
		const imageUrl = await page.locator( 'meta[property="og:image"]' ).getAttribute( 'content' );
		expect( imageUrl ).toMatch( /\/assets\/img\/og-cover\.png$/ );

		const response = await request.get( imageUrl! );

		expect( response.status() ).toBe( 200 );
		expect( response.headers()[ 'content-type' ] ).toBe( 'image/png' );
		const png = await response.body();
		expect( { width: png.readUInt32BE( 16 ), height: png.readUInt32BE( 20 ) } ).toEqual( { width: 1200, height: 630 } );
	} );

	test( 'has Person JSON-LD for Niluthpal Purkayastha', async ( { page } ) => {
		await page.goto( '/' );

		const scripts = await page.locator( 'script[type="application/ld+json"]' ).allTextContents();
		const people = scripts.map( ( text ) => JSON.parse( text ) ).filter( ( data ) => data[ '@type' ] === 'Person' );
		expect( people ).toHaveLength( 1 );
		expect( people[ 0 ] ).toMatchObject( {
			name: 'Niluthpal Purkayastha',
			alternateName: 'dhrupo',
			jobTitle: 'Senior Software Engineer',
			url: SITE_URL,
			worksFor: { '@type': 'Organization', name: 'WPManageNinja' },
		} );
		expect( people[ 0 ].sameAs ).toEqual( [
			'https://github.com/dhrupo',
			'https://linkedin.com/in/niluthpal-purkayastha',
			'https://profiles.wordpress.org/dhrupo/',
		] );
	} );
} );

test.describe( 'single post head', () => {
	const POST_PATH = '/blog/e2e-single-post/';

	test( 'has one canonical and share tags built from the post', async ( { page, baseURL } ) => {
		await page.goto( POST_PATH );
		const permalink = new URL( POST_PATH, baseURL ).href;

		const canonical = page.locator( 'link[rel="canonical"]' );
		await expect( canonical ).toHaveCount( 1 );
		await expect( canonical ).toHaveAttribute( 'href', permalink );
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveAttribute( 'content', 'Short excerpt only.' );

		const og = ( property: string ) => page.locator( `meta[property="og:${ property }"]` );
		await expect( og( 'title' ) ).toHaveAttribute( 'content', 'e2e single post' );
		await expect( og( 'description' ) ).toHaveAttribute( 'content', 'Short excerpt only.' );
		await expect( og( 'type' ) ).toHaveAttribute( 'content', 'article' );
		await expect( og( 'url' ) ).toHaveAttribute( 'content', permalink );
		await expect( page.locator( 'meta[name="twitter:card"]' ) ).toHaveAttribute( 'content', 'summary_large_image' );
	} );

	test( 'og:image is the cover image and loads', async ( { page, request } ) => {
		await page.goto( POST_PATH );
		const imageUrl = await page.locator( 'meta[property="og:image"]' ).getAttribute( 'content' );
		expect( imageUrl ).toMatch( /\/wp-content\/uploads\/.*e2e-cover.*\.png$/ );
		await expect( page.locator( 'main figure.wp-block-post-featured-image img' ) ).toHaveAttribute( 'src', imageUrl! );

		const response = await request.get( imageUrl! );

		expect( response.status() ).toBe( 200 );
		expect( response.headers()[ 'content-type' ] ).toBe( 'image/png' );
	} );

	test( 'a post with no cover gets no og:image and no empty cover figure', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );

		await expect( page.locator( 'meta[property="og:title"]' ) ).toHaveAttribute( 'content', 'e2e code post' );
		await expect( page.locator( 'meta[property="og:image"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'main figure.wp-block-post-featured-image' ) ).toHaveCount( 0 );
	} );

	test( 'a password-protected post shows a visitor no description, no share tags and no "Protected:" meta text', async ( { page } ) => {
		await page.goto( '/blog/e2e-protected-post/' );
		await expect( page.getByLabel( /password/i ) ).toBeVisible();

		await expect( page.locator( 'link[rel="canonical"]' ) ).toHaveCount( 1 );
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'meta[property^="og:"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'meta[name^="twitter:"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'meta[content*="Protected:"]' ) ).toHaveCount( 0 );
	} );

	test( 'a post with no excerpt text gets no empty description but keeps its share title', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-only-post/' );

		await expect( page.locator( 'meta[property="og:title"]' ) ).toHaveAttribute( 'content', 'e2e code only post' );
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'meta[property="og:description"]' ) ).toHaveCount( 0 );
	} );

	test( 'a long post with no excerpt gets a trimmed description with no "[…]" read-more marker', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );

		for ( const tag of [ 'meta[name="description"]', 'meta[property="og:description"]' ] ) {
			const description = await page.locator( tag ).getAttribute( 'content' );
			expect( description ).toMatch( /^link link link .* word39…$/ );
			expect( description ).not.toContain( '[' );
		}
	} );

	test( 'a page gets no article share tags', async ( { page } ) => {
		await page.goto( '/e2e-single-page/' );

		await expect( page.locator( 'meta[property="og:type"]' ) ).toHaveCount( 0 );
		await expect( page.locator( 'meta[name="description"]' ) ).toHaveCount( 0 );
	} );
} );
