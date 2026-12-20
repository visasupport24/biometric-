const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '20mb' }));

// মেইন ডিরেক্টরি থেকে index.html দেখানো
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

// নতুন টেবিল তৈরি (আবেদন নম্বর ও জন্মতারিখসহ)
async function initDB() {
    try {
        const connection = await pool.getConnection();
        const createTableQuery = `
            CREATE TABLE IF NOT EXISTS applicants_biometric (
                id INT AUTO_INCREMENT PRIMARY KEY,
                application_no VARCHAR(100) UNIQUE NOT NULL,
                dob VARCHAR(50) NOT NULL,
                face_image LONGTEXT NOT NULL,
                fingerprint_image LONGTEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;
        await connection.query(createTableQuery);
        connection.release();
        console.log("✅ Aiven MySQL কানেক্টেড এবং applicants_biometric টেবিল প্রস্তুত!");
    } catch (err) {
        console.error("❌ ডেটাবেস কানেকশন ত্রুটি:", err);
    }
}
initDB();

// আবেদন নম্বর, জন্মতারিখ, মুখের ছবি ও আঙুলের ছাপ সেভ করার API রুট
app.post('/api/register', async (req, res) => {
    const { applicationNo, dob, face, fingerprint } = req.body;

    if (!applicationNo || !dob || !face || !fingerprint) {
        return res.status(400).json({ success: false, message: "আবেদন নম্বর, জন্মতারিখ, মুখের ছবি এবং আঙুলের ছাপ—সবগুলোই দিন।" });
    }

    try {
        const query = `
            INSERT INTO applicants_biometric (application_no, dob, face_image, fingerprint_image) 
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                dob = VALUES(dob), 
                face_image = VALUES(face_image), 
                fingerprint_image = VALUES(fingerprint_image)
        `;
        await pool.query(query, [applicationNo, dob, face, fingerprint]);
        res.json({ success: true, message: "✅ আবেদন নম্বর ও বায়োমেট্রিক তথ্য সফলভাবে ডেটাবেসে সেভ হয়েছে!" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "সার্ভারে ডেটা সেভ করতে সমস্যা হয়েছে।" });
    }
});

// সেভ করা আবেদনকারীদের তালিকা দেখার API রুট
app.get('/api/users', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT id, application_no, dob, created_at FROM applicants_biometric ORDER BY id DESC');
        res.json({ success: true, users: rows });
    } catch (err) {
        res.status(500).json({ success: false, message: "ডেটা লোড করতে সমস্যা হয়েছে।" });
    }
});

app.listen(PORT, () => {
    console.log(`🚀 সার্ভার চলছে পোর্ট ${PORT}-এ`);
});
