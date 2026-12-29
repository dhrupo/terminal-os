import { test, expect } from '@playwright/test';
import { CODE_SAMPLE, NOTE_FIXTURES, SINGLE_POST_TAG } from './global-setup';

test.describe( 'code block in a post', () => {
	test( 'renders in a terminal window frame and keeps its text and line breaks exactly', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );

		const codeBlock = page.locator( 'main pre.wp-block-code' );
		expect( await codeBlock.locator( 'code' ).evaluate( ( code ) => code.textContent ) ).toBe( CODE_SAMPLE );
		expect( await codeBlock.locator( 'code' ).evaluate( ( code ) => getComputedStyle( code ).whiteSpace ) ).toBe( 'pre' );
		const titleBar = await codeBlock.evaluate( ( pre ) => getComputedStyle( pre, '::before' ).content );
		expect( titleBar ).toContain( '●' );
		expect( await codeBlock.locator( 'code' ).evaluate( ( code ) => getComputedStyle( code ).fontFamily ) ).toContain( 'JetBrains Mono' );
	} );

	test( 'on a 375px phone the post has no sideways scroll, and the code and table scroll inside their own box', async ( { page } ) => {
		await page.setViewportSize( { width: 375, height: 812 } );
		await page.goto( '/blog/e2e-code-post/' );

		const main = page.locator( 'main' );
		await expect( main.locator( 'blockquote.wp-block-quote' ) ).toContainText( 'A quote inside the code post, with inline code.' );
		const code = main.locator( 'pre.wp-block-code code' );
		const table = main.locator( 'figure.wp-block-table' );
		const scrollsInside = ( box: HTMLElement ) =>
			[ 'auto', 'scroll' ].includes( getComputedStyle( box ).overflowX ) && box.scrollWidth > box.clientWidth && box.getBoundingClientRect().right <= window.innerWidth;
		expect( await code.evaluate( scrollsInside ) ).toBe( true );
		expect( await table.evaluate( scrollsInside ) ).toBe( true );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBe( 375 );
	} );

	test( 'on a 375px phone a long link in a paragraph wraps inside the post', async ( { page } ) => {
		await page.setViewportSize( { width: 375, height: 812 } );
		await page.goto( '/blog/e2e-code-post/' );

		const paragraph = page.locator( 'main .wp-block-post-content > p', { hasText: 'Read more at https://' } );
		await expect( paragraph ).toBeVisible();
		expect( await paragraph.evaluate( ( element ) => element.scrollWidth <= element.clientWidth ) ).toBe( true );
		expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBe( 375 );
	} );

	test( 'a link in post text is underlined, but a button link is not', async ( { page } ) => {
		await page.goto( '/blog/e2e-code-post/' );

		const main = page.locator( 'main' );
		const textLink = main.locator( 'p' ).getByRole( 'link', { name: /^https:\/\/example\.com\/\?token=/ } );
		const buttonLink = main.getByRole( 'link', { name: 'Get the code' } );
		await expect( textLink ).toHaveCSS( 'text-decoration-line', 'underline' );
		await expect( buttonLink ).toHaveCSS( 'text-decoration-line', 'none' );
	} );
} );

// The post body follows dev.to's reading look; titles, dates and tags keep the terminal font.
for ( const colorScheme of [ 'light', 'dark' ] as const ) {
	test.describe( `post body look, ${ colorScheme } theme`, () => {
		test.use( { colorScheme } );

		test( 'reads in a sans font with a dark code panel, a code chip, a 24px list indent and a 4px quote bar', async ( { page } ) => {
			await page.goto( '/blog/e2e-code-post/' );

			const body = page.locator( 'main .wp-block-post-content' );
			const paragraph = body.locator( '> p', { hasText: 'first.' } );
			await expect( paragraph ).not.toHaveCSS( 'font-family', /JetBrains Mono/ );
			await expect( paragraph ).toHaveCSS( 'font-size', '18px' );
			await expect( paragraph ).toHaveCSS( 'line-height', '27px' );
			const codePanel = body.locator( 'pre.wp-block-code' );
			await expect( codePanel ).toHaveCSS( 'background-color', 'rgb(8, 9, 10)' );
			await expect( codePanel.locator( 'code' ) ).toHaveCSS( 'color', 'rgb(248, 248, 242)' );
			await expect( codePanel.locator( 'code' ) ).toHaveCSS( 'font-size', '16px' );
			const inlineCode = paragraph.locator( 'code' );
			await expect( inlineCode ).toHaveCSS( 'border-radius', '6px' );
			await expect( inlineCode ).not.toHaveCSS( 'background-color', 'rgba(0, 0, 0, 0)' );
			await expect( body.locator( 'ul.wp-block-list' ) ).toHaveCSS( 'padding-left', '24px' );
			await expect( body.locator( 'blockquote.wp-block-quote' ) ).toHaveCSS( 'border-left-width', '4px' );
			await expect( page.locator( 'main .post-header h1' ) ).toHaveCSS( 'font-family', /JetBrains Mono/ );
		} );
	} );
}

test.describe( '/blog/ post list', () => {
	test( 'lists published posts newest first, each with date, title link and summary', async ( { page } ) => {
		const response = await page.goto( '/blog/' );
		expect( response?.status() ).toBe( 200 );

		const main = page.getByRole( 'main' );
		await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( '~ ls ./blog/' );
		const titles = main.getByRole( 'heading', { level: 2 } );
		await expect( titles.first() ).toHaveText( 'e2e note 5' );
		await expect( titles.nth( 1 ) ).toHaveText( 'e2e note 4' );
		await expect( titles ).toHaveCount( 10 );

		const newestCard = main.locator( '.note' ).first();
		await expect( newestCard.getByRole( 'link', { name: 'e2e note 5' } ) ).toHaveAttribute( 'href', /\/blog\/e2e-note-5\/$/ );
		await expect( newestCard.locator( 'time' ) ).toHaveAttribute( 'datetime', /^\d{4}-\d{2}-\d{2}T/ );
		await expect( newestCard ).toContainText( 'Excerpt of e2e note 5.' );
	} );

	test( 'each card fills its list row, with no extra space around it', async ( { page } ) => {
		await page.goto( '/blog/' );

		const extraHeights = await page.locator( '.notes-list > li' ).evaluateAll( ( rows ) =>
			rows.map( ( row ) => row.getBoundingClientRect().height - row.querySelector( '.note' )!.getBoundingClientRect().height )
		);
		expect( extraHeights ).toHaveLength( 10 );
		expect( extraHeights.every( ( extra ) => extra < 1 ) ).toBe( true );
	} );

	test( 'never lists a draft', async ( { page } ) => {
		await page.goto( '/blog/' );

		await expect( page.getByRole( 'main' ).getByRole( 'heading', { level: 2 } ).first() ).toBeVisible();
		await expect( page.getByRole( 'main' ) ).not.toContainText( NOTE_FIXTURES.draft );
	} );

	test( 'shows the older posts on page 2', async ( { page } ) => {
		await page.goto( '/blog/' );

		await page.getByRole( 'main' ).getByRole( 'link', { name: /older posts/i } ).click();

		await expect( page ).toHaveURL( /\/blog\/page\/2\/$/ );
		const titles = page.getByRole( 'main' ).getByRole( 'heading', { level: 2 } );
		await expect( titles ).toContainText( [ 'e2e older post 1', 'e2e single post' ] );
	} );

	test( 'a search with no matches says nothing was found, not that the blog is empty', async ( { page } ) => {
		await page.goto( '/?s=e2e-no-post-matches-this' );

		const main = page.getByRole( 'main' );
		await expect( main ).toContainText( 'nothing found.' );
		await expect( main ).not.toContainText( 'no posts yet' );
	} );
} );

test.describe( 'filtered post lists', () => {
	test( 'a tag link on a post opens a list that names the tag and lists its post', async ( { page } ) => {
		await page.goto( '/blog/e2e-single-post/' );

		await page.getByRole( 'main' ).getByRole( 'link', { name: SINGLE_POST_TAG, exact: true } ).click();

		await expect( page ).toHaveURL( new RegExp( `/tag/${ SINGLE_POST_TAG }/$` ) );
		const main = page.getByRole( 'main' );
		await expect( main.getByRole( 'heading', { level: 2, name: `Tag: ${ SINGLE_POST_TAG }` } ) ).toBeVisible();
		await expect( main.getByRole( 'link', { name: 'e2e single post' } ) ).toBeVisible();
	} );

	test( 'a search names the searched words', async ( { page } ) => {
		await page.goto( '/?s=e2e-no-post-matches-this' );

		await expect( page.getByRole( 'main' ).getByRole( 'heading', { level: 2 } ) ).toContainText( 'e2e-no-post-matches-this' );
	} );

	test( 'the blog list shows no tag or search line', async ( { page } ) => {
		await page.goto( '/blog/' );

		const main = page.getByRole( 'main' );
		await expect( main.getByRole( 'heading', { level: 2 } ).first() ).toHaveText( 'e2e note 5' );
		await expect( main ).not.toContainText( 'Tag:' );
		await expect( main ).not.toContainText( 'Search results' );
	} );
} );

test.describe( 'missing page', () => {
	test( 'says the page does not exist and links home, instead of showing the blog list', async ( { page } ) => {
		const response = await page.goto( '/e2e-no-such-page/' );

		expect( response?.status() ).toBe( 404 );
		const main = page.getByRole( 'main' );
		await expect( main.getByRole( 'heading', { level: 1 } ) ).toContainText( 'no such page' );
		await expect( main.getByRole( 'link', { name: /back home/ } ) ).toHaveAttribute( 'href', '/' );
		await expect( main ).not.toContainText( './blog/' );
	} );
} );
