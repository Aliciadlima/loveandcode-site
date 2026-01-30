
const axios = require('axios');
const dotenv = require('dotenv');
dotenv.config();

async function checkToken() {
    try {
        console.log("Checking Token:", process.env.MP_ACCESS_TOKEN);
        const response = await axios.get('https://api.mercadopago.com/users/me', {
            headers: {
                'Authorization': `Bearer ${process.env.MP_ACCESS_TOKEN}`
            }
        });
        console.log("User Info:", response.data);
    } catch (error) {
        console.error("Token Check Error:", error.response ? error.response.data : error.message);
    }
}

checkToken();
