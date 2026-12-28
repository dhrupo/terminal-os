import { test as setup, expect } from '@playwright/test';
import { ADMIN_STATE_FILE } from './auth-state';

// One login for the whole run: parallel WordPress logins race on the user's session_tokens meta and log each other out.
setup( 'log in as admin', async ( { page } ) => {
	await page.goto( '/wp-login.php' );
	// wp-login.php focuses and selects this box after 200 ms; typing before then can land in the wrong box.
	await expect( page.getByLabel( 'Username or Email Address' ) ).toBeFocused();
	await page.getByLabel( 'Username or Email Address' ).fill( 'admin' );
	await page.getByLabel( 'Password', { exact: true } ).fill( 'password' );
	await page.getByRole( 'button', { name: 'Log In' } ).click();

	await expect( page.getByRole( 'heading', { name: 'Dashboard', level: 1 } ) ).toBeVisible();
	await page.context().storageState( { path: ADMIN_STATE_FILE } );
} );
