import React, { useState, useEffect } from "react";
import Header from "./Header";
import Footer from "./Footer";
import Blog from "./Blog";
import Auth from "./Auth";
import "./style.css";
import { supabase } from "./supabase-client";

const FREE_POST_LIMIT = 3; // free or guest users can only create 3 posts

function App() {
  const [blog, setBlog] = useState({ title: "", content: "" });
  const [blogs, setBlogs] = useState([]);
  const [createPost, setCreatePost] = useState(false);

  const [user, setUser] = useState(null);       // null = guest
  const [isPremium, setIsPremium] = useState(false); // comes from profiles.is_premium
  const [loadingPremium, setLoadingPremium] = useState(false);

  // --- Auth state listener (keeps `user` in sync with Supabase auth) ---
  useEffect(() => {
    async function init() {
      try {
        const result = await supabase.auth.getUser();
        const currentUser = result.data.user || null;
        setUser(currentUser);
      } catch (error) {
        console.error("Error getting current user:", error);
        setUser(null);
      }
    }

    init();

    const authListener = supabase.auth.onAuthStateChange(
      function (event, session) {
        if (session && session.user) {
          setUser(session.user);      // logged in
        } else {
          setUser(null);              // logged out
          setIsPremium(false);        // reset premium flag
        }
      }
    );

    // cleanup when component unmounts
    return () => {
      if (authListener && authListener.data && authListener.data.subscription) {
        authListener.data.subscription.unsubscribe();
      }
    };
  }, []);

  // --- Ensure profile exists + fetch premium status whenever `user` changes ---
  useEffect(() => {
    async function ensureProfileAndPremium() {
      if (!user) {
        // no user = guest
        setIsPremium(false);
        return;
      }

      const id = user.id;
      const email = user.email;
      const meta = user.user_metadata || {};

      const displayName =
        meta.full_name ||
        (email ? email.split("@")[0] : null) ||
        "Anonymous";

      const avatarUrl = meta.avatar_url || null;

      // 1) Upsert profile (this does NOT change is_premium)
      const upsertResult = await supabase.from("profiles").upsert(
        {
          id: id,                // must match auth.users.id
          display_name: displayName,
          avatar_url: avatarUrl,
        },
        { onConflict: "id" }
      );

      if (upsertResult.error) {
        console.error("Error upserting profile:", upsertResult.error.message);
      }

      // 2) Fetch is_premium from profiles
      setLoadingPremium(true);
      const profileResult = await supabase
        .from("profiles")
        .select("is_premium")
        .eq("id", id)
        .single();

      if (profileResult.error) {
        console.error("Error fetching premium status:", profileResult.error.message);
        setIsPremium(false);
      } else {
        const premiumFlag = profileResult.data && profileResult.data.is_premium;
        setIsPremium(!!premiumFlag);
      }
      setLoadingPremium(false);
    }

    ensureProfileAndPremium();
  }, [user]);






  
  // --- Load blogs for logged-in user ---
  const loadBlogs = async () => {
    if (!user) {
      // guest: no DB data
      setBlogs([]);
      return;
    }

    try {
      const result = await supabase
        .from("tasks")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });

      if (result.error) {
        throw result.error;
      }

      setBlogs(result.data || []);
    } catch (error) {
      console.error("Error loading blogs:", error.message);
    }
  };

  // reload when user changes (sign in / out)
  useEffect(() => {
    loadBlogs();
  }, [user]);

  // --- Form handlers ---
  function handleChange(event) {
    const name = event.target.name;
    const value = event.target.value;
    setBlog(function (prev) {
      return { ...prev, [name]: value };
    });
  }

  // --- Upgrade to Premium (Stripe Checkout) ---
  async function handleUpgrade() {
    if (!user) {
      alert("Please sign in to upgrade to premium.");
      return;
    }

    try {
      // VITE_API_BASE_URL should point to your backend, e.g. http://localhost:5000
      const response = await fetch(
        import.meta.env.VITE_API_BASE_URL + "/create-checkout-session",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.id,
            email: user.email,
          }),
        }
      );

      const data = await response.json();

      if (data && data.url) {
        // Redirect browser to Stripe's Checkout page
        window.location.href = data.url;
      } else {
        console.error("Failed to create Checkout Session:", data);
        alert("Something went wrong starting the payment. Please try again.");
      }
    } catch (error) {
      console.error("Error calling upgrade endpoint:", error);
      alert("Unable to start payment. Please try again.");
    }
  }

  // --- Create / save blog (with free vs premium limits) ---
  const submitPost = async () => {
    try {
      if (blog.title.trim() === "" || blog.content.trim() === "") {
        return;
      }

      // 1) Guest mode limit: only local posts, max FREE_POST_LIMIT
      if (!user && blogs.length >= FREE_POST_LIMIT) {
        alert(
          "Guest users can only create " +
            FREE_POST_LIMIT +
            " posts. Sign up and upgrade to Premium to save more posts."
        );
        return;
      }

      // 2) Signed-in FREE user limit: only FREE_POST_LIMIT saved posts
      if (user && !isPremium && blogs.length >= FREE_POST_LIMIT) {
        alert(
          "Free plan limit reached (" +
            FREE_POST_LIMIT +
            " posts). Please upgrade to Premium to add more."
        );
        return;
      }

      // 3) Actually create the post
      if (!user) {
        // Guest mode: keep only in local state (not saved in Supabase)
        const fakeRow = {
          id: Date.now(),
          title: blog.title,
          content: blog.content,
        };
        setBlogs(function (prev) {
          return [...prev, fakeRow];
        });
      } else {
        // Logged-in: save to Supabase
        const result = await supabase
          .from("tasks")
          .insert({
            title: blog.title,
            content: blog.content,
            user_id: user.id,
          })
          .select()
          .single();

        if (result.error) {
          throw result.error;
        }

        const newRow = result.data;
        setBlogs(function (prev) {
          return [...prev, newRow];
        });
      }

      setCreatePost(false);
      setBlog({ title: "", content: "" });
    } catch (error) {
      console.error("Error adding blog:", error.message);
    }
  };

  // --- Edit blog ---
  async function editBlog(id, editedBlog) {
    try {
      if (!user) {
        // guest mode: local only
        setBlogs(function (prev) {
          return prev.map(function (item) {
            if (item.id === id) {
              return { ...item, ...editedBlog };
            }
            return item;
          });
        });
        return;
      }

      const result = await supabase
        .from("tasks")
        .update(editedBlog)
        .eq("id", id)
        .eq("user_id", user.id)
        .select()
        .single();

      if (result.error) {
        throw result.error;
      }

      const updatedRow = result.data;

      setBlogs(function (prev) {
        return prev.map(function (item) {
          if (item.id === id) {
            return updatedRow;
          }
          return item;
        });
      });
    } catch (error) {
      console.error("Error editing blog:", error.message);
    }
  }

  // --- Delete blog ---
  async function deleteBlog(id) {
    try {
      if (!user) {
        // guest mode: local only
        setBlogs(function (prev) {
          return prev.filter(function (item) {
            return item.id !== id;
          });
        });
        return;
      }

      const result = await supabase
        .from("tasks")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id);

      if (result.error) {
        throw result.error;
      }

      setBlogs(function (prev) {
        return prev.filter(function (item) {
          return item.id !== id;
        });
      });
    } catch (error) {
      console.error("Error deleting blog:", error.message);
    }
  }

  return (
    <div>
      <Header />

      {/* Auth controls */}
      <Auth user={user} />

      {/* Plan / Premium info + Upgrade button */}
      <div>
        {!user && (
          <p>
            You are in guest mode. You can create up to {FREE_POST_LIMIT}{" "}
            temporary posts (not saved to the database).
          </p>
        )}

        {user && (
          <div>
            {loadingPremium ? (
              <p>Checking premium status...</p>
            ) : isPremium ? (
              <p>You are a Premium user 🎉 You can create unlimited posts.</p>
            ) : (
              <div>
                <p>
                  Free plan: you can create up to {FREE_POST_LIMIT} saved posts.
                  Upgrade to Premium for unlimited posts.
                </p>
                <button onClick={handleUpgrade}>Upgrade to Premium</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create new blog */}
      {!createPost && (
        <button onClick={() => setCreatePost(true)}>+ Create New Blog</button>
      )}

      {createPost && (
        <div>
          <input
            name="title"
            type="text"
            value={blog.title}
            onChange={handleChange}
            placeholder="Title..."
          />
          <textarea
            name="content"
            rows="5"
            value={blog.content}
            onChange={handleChange}
            placeholder="Content..."
          />
          <button onClick={submitPost}>Save</button>
          <button
            onClick={() => {
              setCreatePost(false);
              setBlog({ title: "", content: "" });
            }}
          >
            Cancel
          </button>
        </div>
      )}

      <hr />
      <h2>Blog List</h2>

      {blogs.map(function (b) {
        return (
          <Blog
            key={b.id}
            id={b.id}
            title={b.title}
            content={b.content}
            onDelete={deleteBlog}
            onEdit={editBlog}
          />
        );
      })}

      <Footer />
    </div>
  );
}

export default App;
