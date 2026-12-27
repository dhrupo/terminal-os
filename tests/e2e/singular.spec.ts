import { test, expect } from '@playwright/test';
import { SINGULAR_FIXTURES } from './global-setup';

test.describe( 'single post and page', () => {
	for ( const fixture of SINGULAR_FIXTURES ) {
		test( `a ${ fixture.type } shows its title and full content, not the excerpt`, async ( { page } ) => {
			await page.goto( `/${ fixture.title.replace( / /g, '-' ) }/` );

			const main = page.locator( 'main' );
			await expect( main.getByRole( 'heading', { level: 1 } ) ).toHaveText( fixture.title );
			await expect( main ).toContainText( fixture.body );
			await expect( main ).not.toContainText( 'Short excerpt only.' );
		} );
	}
} );
