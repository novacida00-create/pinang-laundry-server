require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const midtransClient = require("midtrans-client");

const app = express();
app.use(cors());
app.use(express.json());

// Serve built frontend
app.use(express.static(path.join(__dirname, "..", "frontend", "pos-laundry", "dist")));

// Snap API instance
const snap = new midtransClient.Snap({
  isProduction: process.env.MIDTRANS_IS_PRODUCTION === "true",
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

// Create transaction & get Snap token
app.post("/api/midtrans/transaction", async (req, res) => {
  try {
    const { order_id, gross_amount, customer_details } = req.body;

    if (!order_id || !gross_amount) {
      return res.status(400).json({ error: "order_id and gross_amount required" });
    }

    const parameter = {
      transaction_details: {
        order_id: order_id,
        gross_amount: gross_amount,
      },
      credit_card: { secure: true },
      customer_details: customer_details || {
        first_name: "Pelanggan",
        phone: "",
      },
    };

    const transaction = await snap.createTransaction(parameter);
    res.json({
      snap_token: transaction.token,
      redirect_url: transaction.redirect_url,
    });
  } catch (err) {
    console.error("Midtrans error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Check transaction status
app.get("/api/midtrans/status/:order_id", async (req, res) => {
  try {
    const status = await snap.transaction.status(req.params.order_id);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Webhook notification from Midtrans
app.post("/api/midtrans/notification", async (req, res) => {
  try {
    const notification = await snap.transaction.notification(req.body);
    const orderId = notification.order_id;
    const transactionStatus = notification.transaction_status;
    const fraudStatus = notification.fraud_status;

    console.log(`Order ${orderId}: ${transactionStatus} (${fraudStatus})`);

    if (transactionStatus === "capture" || transactionStatus === "settlement") {
      console.log(`Payment SUCCESS for order ${orderId}`);
    } else if (["deny", "cancel", "expire"].includes(transactionStatus)) {
      console.log(`Payment FAILED for order ${orderId}`);
    } else if (transactionStatus === "pending") {
      console.log(`Payment PENDING for order ${orderId}`);
    }

    res.status(200).json({ status: "ok" });
  } catch (err) {
    console.error("Notification error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Core API instance for direct QRIS
const core = new midtransClient.CoreApi({
  isProduction: process.env.MIDTRANS_IS_PRODUCTION === "true",
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

// Create QRIS transaction directly (bypass Snap)
app.post("/api/midtrans/qris", async (req, res) => {
  try {
    const { order_id, gross_amount, customer_details } = req.body;
    if (!order_id || !gross_amount) {
      return res.status(400).json({ error: "order_id and gross_amount required" });
    }
    const parameter = {
      payment_type: "qris",
      transaction_details: {
        order_id: order_id,
        gross_amount: gross_amount,
      },
      item_details: [{
        id: "laundry-1",
        price: gross_amount,
        quantity: 1,
        name: "Laundry",
      }],
      customer_details: customer_details || {
        first_name: "Pelanggan",
        phone: "",
      },
    };
    const result = await core.charge(parameter);
    const qrUrl = result.actions?.[0]?.url;
    res.json({
      order_id,
      qr_url: qrUrl,
      transaction_status: result.transaction_status,
    });
  } catch (err) {
    console.error("QRIS error:", err);
    res.status(500).json({ error: err.message });
  }
});

// SPA fallback - serve index.html for all non-API routes
app.get("*", (req, res) => {
  if (req.path.startsWith("/api")) {
    return res.status(404).json({ error: "API endpoint not found" });
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "pos-laundry", "dist", "index.html"));
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Frontend: http://localhost:${PORT}`);
  console.log(`Midtrans mode: ${process.env.MIDTRANS_IS_PRODUCTION === "true" ? "PRODUCTION" : "SANDBOX"}`);
});
