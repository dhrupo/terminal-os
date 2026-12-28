import { test, expect } from '@playwright/test';
import { SINGLE_POST_TAG, SINGULAR_FIXTURES } from './global-setup';

function fixturePath( fixture: ( typeof SINGULAR_FIXTURES )[ number ] ) {
	return fixture.type === 'post' ? `/blog/${ fixture.slug }/` : `/${ fixture.slug }/`;
}

test.describe( 'single post and page', () => {
	for ( const fixture of SINGULAR_FIXTURES ) {
		test( `a ${ fixture.type } shows its title and full content, not the excerpt`, async ( { page } ) => {
			await page.goto( fixturePath( fixture ) );

			const main = page.locator( 'main' );
			await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( fixture.title );
			await expect( main ).toContainText( fixture.body );
			await expect( main ).not.toContainText( 'Short excerpt only.' );
		} );
	}

	test( 'a post shows its date, cover image and tags', async ( { page } ) => {
		await page.goto( '/blog/e2e-single-post/' );

		const main = page.locator( 'main' );
		await expect( main.locator( 'time' ) ).toHaveAttribute( 'datetime', /^2001-01-01T/ );
		const cover = main.locator( 'figure.wp-block-post-featured-image img' );
		await expect( cover ).toHaveAttribute( 'src', /\/wp-content\/uploads\/.*e2e-cover.*\.png$/ );
		await expect( cover ).toHaveJSProperty( 'complete', true );
		expect( await cover.evaluate( ( image: HTMLImageElement ) => image.naturalWidth ) ).toBeGreaterThan( 0 );
		await expect( main.getByRole( 'link', { name: SINGLE_POST_TAG, exact: true } ) ).toHaveAttribute( 'href', /\/tag\/e2e-tag\/$/ );
	} );

	test( 'a page shows no date', async ( { page } ) => {
		await page.goto( '/e2e-single-page/' );

		const main = page.locator( 'main' );
		await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( 'e2e single page' );
		await expect( main.locator( 'time' ) ).toHaveCount( 0 );
	} );
} );
