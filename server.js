const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// ১০টি আঙুল ও মুখের ছবি রিসিভ করার জন্য লিমিট 50mb করা হয়েছে
app.use(cors());
app.use(express.json({ limit: '50mb' }));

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

// ১০ আঙুলের বায়োমেট্রিক টেবিল তৈরি
async function initDB() {
    try {
        const connection = await pool.getConnection();
        const createTableQuery = `
            CREATE TABLE IF NOT EXISTS applicants_ten_fingers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                application_no VARCHAR(100) UNIQUE NOT NULL,
                dob VARCHAR(50) NOT NULL,
                face_image LONGTEXT NOT NULL,
                fingerprints_json LONGTEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;
        await connection.query(createTableQuery);
        connection.release();
        console.log("✅ Aiven MySQL কানেক্টেড এবং applicants_ten_fingers টেবিল প্রস্তুত!");
    } catch (err) {
        console.error("❌ ডেটাবেস কানেকশন ত্রুটি:", err);
    }
}
initDB();

// আবেদন নম্বর, জন্মতারিখ, মুখের ছবি ও ১০ আঙুলের ছাপ সেভ করার API রুট
app.post('/api/register', async (req, res) => {
    const { applicationNo, dob, face, fingerprints } = req.body;

    if (!applicationNo || !dob || !face || !fingerprints || Object.keys(fingerprints).length < 10) {
        return res.status(400).json({ 
            success: false, 
            message: "আবেদন নম্বর, জন্মতারিখ, মুখের ছবি এবং ১০টি আঙুলের সবগুলো ছাপ দিন।" 
        });
    }

    try {
        const fingerprintsStr = JSON.stringify(fingerprints);
        const query = `
            INSERT INTO applicants_ten_fingers (application_no, dob, face_image, fingerprints_json) 
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                dob = VALUES(dob), 
                face_image = VALUES(face_image), 
                fingerprints_json = VALUES(fingerprints_json)
        `;
        await pool.query(query, [applicationNo, dob, face, fingerprintsStr]);
        res.json({ success: true, message: "✅ আবেদন নম্বর, মুখের ছবি ও ১০টি আঙুলের ছাপ সফলভাবে সেভ হয়েছে!" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "সার্ভারে ডেটা সেভ করতে সমস্যা হয়েছে।" });
    }
});

// সেভ করা আবেদনকারীদের তালিকা দেখার API রুট
app.get('/api/users', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT id, application_no, dob, created_at FROM applicants_ten_fingers ORDER BY id DESC');
        res.json({ success: true, users: rows });
    } catch (err) {
        res.status(500).json({ success: false, message: "ডেটা লোড করতে সমস্যা হয়েছে।" });
    }
});

app.listen(PORT, () => {
    console.log(`🚀 সার্ভার চলছে পোর্ট ${PORT}-এ`);
});
