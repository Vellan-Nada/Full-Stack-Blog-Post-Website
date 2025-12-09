import "dotenv/config"; // auto loads .env
import express from "express";
import cors from "cors";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const app = express();

// --- Basic setup ---
// Allow your frontend to call this server.
// For development, you can allow all origins with cors().
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "*",
  })
);

// IMPORTANT: we will attach body parsers in a specific order.
// Webhook route needs raw body, so we define that route BEFORE express.json().

// --- Stripe & Supabase clients ---

// Stripe secret key from your Stripe Dashboard (Backend ONLY)
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

// Supabase service role key (Backend ONLY, never in frontend)
// This key bypasses RLS, so keep it secret.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Webhook secret from Stripe (for verifying the webhook signature)
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

// ------------------------------
// 1) Stripe Webhook Endpoint
// ------------------------------
// This route receives events from Stripe (e.g. checkout.session.completed).
// We must use express.raw here so Stripe can verify the signature correctly.
app.post(
  "/webhooks/stripe",
  express.raw({ type: "application/json" }), // raw body
  async (req, res) => {
    const sig = req.headers["stripe-signature"];

    let event;

    try {
      // Verify this request really came from Stripe
      event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } catch (err) {
      console.error("❌ Webhook signature verification failed:", err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // Handle the event type that we care about
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;

      // We set this metadata when creating the Checkout Session
      const supabaseUserId =
        session.metadata && session.metadata.supabase_user_id;

      console.log("✅ Checkout session completed for:", supabaseUserId);

      if (supabaseUserId) {
        // Mark this user as premium in Supabase
        const { error } = await supabase
          .from("profiles")
          .update({ is_premium: true })
          .eq("id", supabaseUserId);

        if (error) {
          console.error("Error updating user to premium:", error.message);
        } else {
          console.log("User upgraded to premium in Supabase:", supabaseUserId);
        }
      }
    } else {
      // For debugging: log other event types (optional)
      console.log(`Unhandled Stripe event type: ${event.type}`);
    }

    // Tell Stripe we received the event
    res.json({ received: true });
  }
);

// ------------------------------
// 2) JSON body parser for normal routes
// ------------------------------
// We attach JSON parser AFTER the webhook route, so the webhook keeps raw body.
app.use(express.json());

// ------------------------------
// 3) Create Checkout Session
// ------------------------------
// Frontend will call this when the user clicks "Upgrade to Premium".
app.post("/create-checkout-session", async (req, res) => {
  try {
    const { userId, email } = req.body;

    if (!userId || !email) {
      return res
        .status(400)
        .json({ error: "userId and email are required in the request body." });
    }

    // Create a Checkout Session on Stripe
    // STRIPE_PREMIUM_PRICE_ID should be a Price ID from your Stripe Dashboard
    const session = await stripe.checkout.sessions.create({
      mode: "payment", // "payment" = one-time payment; use "subscription" if you want recurring
      line_items: [
        {
          price: process.env.STRIPE_PREMIUM_PRICE_ID,
          quantity: 1,
        },
      ],
      customer_email: email, // pre-fill email in Stripe
      metadata: {
        supabase_user_id: userId, // so webhook knows which user to upgrade
      },
      success_url: `${process.env.FRONTEND_URL}/`, // where to send user after successful payment
      cancel_url: `${process.env.FRONTEND_URL}/`, // where to send user if they cancel
    });

    console.log("Created Checkout Session:", session.id);

    // Send the URL back to the frontend so it can redirect
    res.json({ url: session.url });
  } catch (err) {
    console.error("Error creating Checkout Session:", err);
    res.status(500).json({ error: "Failed to create Checkout Session" });
  }
});

// Simple health check route
app.get("/", (req, res) => {
  res.send("Stripe + Supabase server is running.");
});

// Start the server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`✅ Server listening on port ${PORT}`);
});
