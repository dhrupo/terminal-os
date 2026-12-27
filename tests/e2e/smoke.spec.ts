import { test, expect } from '@playwright/test';

test( 'home page loads with a title', async ( { page } ) => {
	const response = await page.goto( '/' );

	expect( response?.status() ).toBe( 200 );
	await expect( page ).toHaveTitle( /\S/ );
} );
