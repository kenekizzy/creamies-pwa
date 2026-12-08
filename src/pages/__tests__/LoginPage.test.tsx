import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const signInMock = vi.fn();

vi.mock('../../services/supabaseClient', () => ({
  supabase: {
    auth: {
      signInWithPassword: (...args: unknown[]) => signInMock(...args),
    },
  },
}));

import { LoginPage } from '../LoginPage';

describe('LoginPage', () => {
  it('validates empty fields, surfaces auth/profile errors, and calls onSignedIn on success', async () => {
    const user = userEvent.setup();
    const onSignedIn = vi.fn();
    signInMock.mockReset();

    const { rerender } = render(
      <LoginPage externalError="Profile lookup failed" onSignedIn={onSignedIn} />
    );
    expect(screen.getByText(/Profile lookup failed/i)).toBeInTheDocument();

    // Empty submit shows validation message
    await user.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(screen.getByText(/Enter your email and password/i)).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();

    // Failed auth shows Supabase error message
    signInMock.mockResolvedValueOnce({ error: { message: 'Invalid login credentials' } });
    await user.type(screen.getByLabelText(/Email Address/i), 'owner@creamies.ng');
    await user.type(screen.getByLabelText(/Password/i), 'wrongpass');
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByText(/Invalid login credentials/i)).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();

    // Successful auth invokes onSignedIn
    rerender(<LoginPage externalError={null} onSignedIn={onSignedIn} />);
    signInMock.mockResolvedValueOnce({ error: null });
    await user.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });
});
