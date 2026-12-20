const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// সরাসরি মেইন ডিরেক্টরি থেকে index.html ওপেন করার রুট
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Aiven MySQL কানেকশন পুল
const pool = mysql.createPool({
    uri: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    },
    waitForConnections: true,
    connectionLimit: 10
});

// সার্ভার চালু হলে অটোমেটিক ডেটাবেস টেবিল তৈরি করা
async function initDB() {
    try {
        const connection = await pool.getConnection();
        const createTableQuery = `
            CREATE TABLE IF NOT EXISTS users_biometric (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_name VARCHAR(100) NOT NULL,
                user_email VARCHAR(100) UNIQUE NOT NULL,
                fingerprint_image LONGTEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;
        await connection.query(createTableQuery);
        connection.release();
        console.log("✅ Aiven MySQL কানেক্টেড এবং টেবিল প্রস্তুত!");
    } catch (err) {
        console.error("❌ ডেটাবেস কানেকশন ত্রুটি:", err);
    }
}
initDB();

// ফিঙ্গারপ্রিন্ট ডেটা সেভ করার API রুট
app.post('/api/register', async (req, res) => {
    const { name, email, fingerprint } = req.body;

    if (!name || !email || !fingerprint) {
        return res.status(400).json({ success: false, message: "সবগুলো তথ্য পূরণ করুন এবং আঙুলের ছাপ নিন।" });
    }

    try {
        const query = `
            INSERT INTO users_biometric (user_name, user_email, fingerprint_image) 
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE user_name = VALUES(user_name), fingerprint_image = VALUES(fingerprint_image)
        `;
        await pool.query(query, [name, email, fingerprint]);
        res.json({ success: true, message: "আঙুলের ছাপ সফলভাবে ডেটাবেসে সংরক্ষিত হয়েছে!" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "সার্ভারে ডেটা সেভ করতে সমস্যা হয়েছে।" });
    }
});

// সেভ করা ইউজারদের তালিকা দেখার API রুট
app.get('/api/users', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT id, user_name, user_email, created_at FROM users_biometric ORDER BY id DESC');
        res.json({ success: true, users: rows });
    } catch (err) {
        res.status(500).json({ success: false, message: "ডেটা লোড করতে সমস্যা হয়েছে।" });
    }
});

app.listen(PORT, () => {
    console.log(`🚀 সার্ভার চলছে পোর্ট ${PORT}-এ`);
});
