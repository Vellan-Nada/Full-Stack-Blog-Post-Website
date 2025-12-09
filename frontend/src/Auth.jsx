import React, { useState } from "react";
import { supabase } from "./supabase-client";

function Auth({ user }) {
  const [showSignIn, setShowSignIn] = useState(false);
  const [showSignUp, setShowSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  const resetForm = () => {
    setEmail("");
    setPassword("");
    setMessage("");
  };

  const handleSignUp = async () => {
    setMessage("");
    const { error } = await supabase.auth.signUp({ email, password });

    if (error) {
      setMessage(error.message);
      return;
    }

    setMessage("Check your email to confirm your account.");
    resetForm();
    setShowSignUp(false);
  };

  const handleSignIn = async () => {
    setMessage("");
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setMessage(error.message);
      return;
    }

    resetForm();
    setShowSignIn(false);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    resetForm();
  };

  const handleGoogleSignIn = async () => {
    setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin,
      },
    });

    if (error) {
      setMessage(error.message);
    }
    // user will be updated in App via onAuthStateChange
  };

  return (
    <div>
      {!user ? (
        <>
          <button
            onClick={() => {
              setShowSignIn((prev) => !prev);
              setShowSignUp(false);
              setMessage("");
            }}
          >
            Sign In
          </button>

          <button
            onClick={() => {
              setShowSignUp((prev) => !prev);
              setShowSignIn(false);
              setMessage("");
            }}
          >
            Sign Up
          </button>

          <button onClick={handleGoogleSignIn}>Sign in with Google</button>
        </>
      ) : (
        <>
          <span style={{ marginRight: "8px" }}>
            Signed in as {user.email}
          </span>
          <button onClick={handleSignOut}>Sign Out</button>
        </>
      )}

      {/* Sign In form */}
      {showSignIn && !user && (
        <div>
          <input
            type="email"
            placeholder="email..."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder="password..."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button onClick={handleSignIn}>Sign In</button>
          <button
            onClick={() => {
              setShowSignIn(false);
              resetForm();
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Sign Up form */}
      {showSignUp && !user && (
        <div>
          <input
            type="email"
            placeholder="email..."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder="password..."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button onClick={handleSignUp}>Sign Up</button>
          <button
            onClick={() => {
              setShowSignUp(false);
              resetForm();
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {message && <p>{message}</p>}
      {!user && <p>Guest mode: posts are only kept locally.</p>}
    </div>
  );
}

export default Auth;
