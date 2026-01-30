const express = require('express');
const cors = require('cors');
const mercadopago = require('mercadopago');
const dotenv = require('dotenv');
const path = require('path');
const axios = require('axios'); // Added for Discord Auth

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// --- DISCORD WEBHOOK NOTIFICATION ---
    const sendDiscordNotification = async (title, description, color, fields = []) => {
        const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
        if (!webhookUrl) return;

        try {
            await axios.post(webhookUrl, {
                embeds: [{
                    title: title,
                    description: description,
                    color: color, // Decimal color
                    fields: fields,
                    footer: { text: "Love&CODE System" },
                    timestamp: new Date()
                }]
            });
        } catch (error) {
            console.error("Failed to send Discord notification:", error.message);
        }
    };

    // API: Generic Notification Endpoint (Called by Client)
    app.post('/api/notify-discord', async (req, res) => {
        const { title, description, type, fields } = req.body;
        
        // Map types to colors
        const colors = {
            'info': 3447003, // Blue
            'success': 5763719, // Green
            'warning': 16776960, // Yellow
            'error': 15548997 // Red
        };

        await sendDiscordNotification(title, description, colors[type] || colors['info'], fields);
        res.json({ success: true });
    });

    // --- DISCORD AUTHENTICATION ---

// 1. Redirect to Discord
app.get('/auth/discord', (req, res) => {
    const { DISCORD_CLIENT_ID, DISCORD_REDIRECT_URI } = process.env;
    
    if (!DISCORD_CLIENT_ID || DISCORD_CLIENT_ID === 'YOUR_CLIENT_ID') {
        return res.send('<h1>Erro: Configuração do Discord Ausente</h1><p>Por favor, configure o CLIENT_ID no arquivo .env</p>');
    }

    const url = `https://discord.com/api/oauth2/authorize?client_id=${DISCORD_CLIENT_ID}&redirect_uri=${encodeURIComponent(DISCORD_REDIRECT_URI)}&response_type=code&scope=identify%20email`;
    res.redirect(url);
});

// 2. Callback
app.get('/auth/discord/callback', async (req, res) => {
    const { code } = req.query;
    const { DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI } = process.env;

    if (!code) {
        return res.redirect('/login.html?error=no_code');
    }

    try {
        // Exchange code for token
        const tokenResponse = await axios.post(
            'https://discord.com/api/oauth2/token',
            new URLSearchParams({
                client_id: DISCORD_CLIENT_ID,
                client_secret: DISCORD_CLIENT_SECRET,
                grant_type: 'authorization_code',
                code,
                redirect_uri: DISCORD_REDIRECT_URI
            }),
            {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            }
        );

        const { access_token } = tokenResponse.data;

        // Get User Info
        const userResponse = await axios.get('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${access_token}` }
        });

        const user = userResponse.data;

        // Determine Role
        // Admin role is now only via Email/Password login, not Discord ID
        const role = 'client';

        // Render a page to save session and redirect
        // We use localStorage to match the existing frontend auth logic
        // IMPORTANT: FRONTEND_URL must be set in .env (e.g., https://lovecodeshop.netlify.app)
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000'; // Fallback to localhost if not set
        
        const script = `
            <script>
                const user = {
                    uid: '${user.id}',
                    name: '${user.username}',
                    email: '${user.email || user.username + "@discord.com"}',
                    avatar: '${user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : "assets/img/default-avatar.png"}',
                    role: '${role}'
                };
                localStorage.setItem('user_session', JSON.stringify(user));
                window.location.href = '${frontendUrl}${role === 'admin' ? '/admin.html' : '/dashboard.html'}';
            </script>
        `;

        res.send(`
            <html>
                <body style="background:#1a1a2e;color:white;display:flex;justify-content:center;align-items:center;height:100vh;font-family:sans-serif;">
                    <div style="text-align:center;">
                        <h2>Login com Discord realizado!</h2>
                        <p>Redirecionando...</p>
                    </div>
                    ${script}
                </body>
            </html>
        `);

    } catch (error) {
        console.error('Discord Auth Error:', error.response ? error.response.data : error.message);
        res.redirect('/login.html?error=auth_failed');
    }
});

// Initialize Firebase Admin (Production Ready)
/*
try {
    const serviceAccount = require('./serviceAccountKey.json');
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
    console.log("Firebase Admin Initialized");
} catch (e) {
    console.log("Firebase Admin not initialized (Missing serviceAccountKey.json) - Running in basic mode");
}
*/

// Configure Mercado Pago
mercadopago.configure({
    access_token: process.env.MP_ACCESS_TOKEN
});

// API: Create Payment (PIX)
app.post('/api/create_payment', async (req, res) => {
    const { orderId, amount, description, email } = req.body;

    if (!orderId || !amount) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    try {
        // USE AXIOS DIRECTLY
        const payment_payload = {
            transaction_amount: parseFloat(amount),
            description: description || `Order #${orderId}`,
            payment_method_id: 'pix',
            payer: {
                email: `test_user_${Date.now()}@test.com`,
                first_name: 'Wanjerd',
                last_name: 'Nunes'
            },
            external_reference: orderId,
            notification_url: `${process.env.BASE_URL}/webhook/mercadopago`
        };

        console.log("Creating payment with Axios (Corrected)...", payment_payload);

        // NOTE: 'Unauthorized use of live credentials' with a TEST token usually means 
        // the Application created in Mercado Pago is "Production" but hasn't been activated/certified,
        // OR we are mixing Sandbox/Prod logic. 
        // Since we ARE using a TEST token, we don't need 'X-Idempotency-Key' which sometimes triggers checks.

        const mpResponse = await axios.post('https://api.mercadopago.com/v1/payments', payment_payload, {
            headers: {
                'Authorization': `Bearer ${process.env.MP_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
                'X-Idempotency-Key': `pix-${orderId}-${Date.now()}` // Re-added because Prod/APP_USR requires it
            }
        });

        console.log("Payment Created:", mpResponse.data.id);
        res.json(mpResponse.data);

    } catch (error) {
        console.error("MP API Error:", error.response ? error.response.data : error.message);
        res.status(500).json({ 
            error: 'Failed to create payment', 
            details: error.response ? error.response.data : error.message 
        });
    }
});

// API: Check Payment Status (For "Já paguei" button or polling)
app.get('/api/check_status/:id', async (req, res) => {
    const paymentId = req.params.id;
    try {
        const response = await mercadopago.payment.get(paymentId);
        res.json({
            id: response.body.id,
            status: response.body.status,
            status_detail: response.body.status_detail
        });
    } catch (error) {
        console.error("Check Status Error:", error);
        res.status(500).json({ error: 'Failed to check status' });
    }
});

// Webhook: Handle Mercado Pago Notifications
app.post('/webhook/mercadopago', async (req, res) => {
    const { type, data } = req.body;
    const topic = req.query.topic || type;
    const id = req.query.id || (data ? data.id : null);

    console.log(`Webhook received: ${topic} - ${id}`);
    console.log('Webhook Body:', JSON.stringify(req.body, null, 2)); // Debug log

    if (topic === 'payment' && id) {
        try {
            const payment = await mercadopago.payment.get(id);
            const status = payment.body.status;
            const orderId = payment.body.external_reference;

            console.log(`Payment ${id} for Order ${orderId} is ${status}`);

            if (status === 'approved') {
                        console.log(`✅ Order ${orderId} PAID! Updating database...`);
                        
                        // Notify Discord
                        await sendDiscordNotification(
                            "💰 Pagamento Aprovado!",
                            `O pagamento do pedido **${orderId}** foi confirmado via PIX.`,
                            5763719, // Green
                            [{ name: "Valor", value: "R$ Pago", inline: true }]
                        );

                        // Update Firebase if initialized
                        if (admin.apps.length) {
                            try {
                                const db = admin.firestore();
                                await db.collection('orders').doc(orderId).update({
                                    status: 'paid',
                                    paidAt: new Date().toISOString()
                                });
                                console.log(`Order ${orderId} updated in Firebase`);
                            } catch (dbError) {
                                console.error("Error updating Firebase:", dbError);
                            }
                        }
            }
        } catch (error) {
            console.error("Webhook Error:", error);
        }
    }

    res.status(200).send('OK');
});

if (require.main === module) {
    app.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
    });
}

module.exports = app;
