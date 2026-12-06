# **EasyBridge: แผนพัฒนาโปรเจกต์ฉบับสมบูรณ์**

# **EasyBridge**

This project was created by a GitHub user named 'atom3379' (https://github.com/atom3379) and has no affiliation with EasyDonate.
โปรเจกต์นี้สร้างขึ้นโดยผู้ใช้งาน GitHub ที่ชื่อ 'atom3379' (https://github.com/atom3379) และไม่มีผลประโยชน์ใด ๆ ที่ร่วมกันกับ EasyDonate

Open Source

**Donation Detection & Order Management**

A lightweight bridge between donations and external order systems.

**Webhook**

รับข้อมูล

**Identity**

ระบุตัวตน

**Orders**

จัดการคำสั่งซื้อ

กูจะรวบรวมทุกอย่างที่เราตกลงกันไว้ โดยยึดแนวทางล่าสุดเป็นหลัก รวมถึงการเปลี่ยนจาก SHA-256 เป็น SHA-1, การแยก Alert เป็น Optional Module, การจัดการ Order ID, Transaction ID และ Partial Payment

จะไม่เพิ่มระบบส่งของเข้าเกม เพราะเราไม่ได้ต้องการให้ EasyBridge ทำหน้าที่นั้น

# **1. แนวคิดหลักของ EasyBridge**

EasyBridge เป็น Open Source Project ที่ทำหน้าที่เป็นตัวกลางระหว่าง EasyDonate กับระบบภายนอกของ Developer

เป้าหมายหลักมี 4 อย่าง:

1. ตรวจจับรายการเงินเข้าผ่าน EasyDonate Webhook
2. จำแนก Donation ว่าเป็นการสนับสนุนหรือการเติมเงิน
3. จัดการ Order ID และ Transaction ID รวมถึงการชำระเงินหลายครั้ง
4. เก็บประวัติธุรกรรมเพื่อให้เจ้าของระบบตรวจสอบได้

**EasyBridge ไม่ใช่ Payment Gateway และไม่ใช่ระบบส่งสินค้า**

รูปแบบการรับเงินของโปรเจกต์นี้คือ:

- ผู้เล่นโอนเงินเข้า TrueMoney ของเจ้าของระบบโดยตรง
- EasyDonate เชื่อมต่อกับ TrueMoney ของเจ้าของระบบอยู่แล้ว
- EasyDonate ตรวจจับรายการเงินเข้า
- EasyDonate ส่ง Webhook มายัง EasyBridge
- EasyBridge นำข้อมูลไปประมวลผล

ดังนั้นเราไม่ต้องเขียนระบบเชื่อม TrueMoney หรือระบบตรวจสลิปเอง

## **ขอบเขตของโปรเจกต์**

| ความสามารถ               | สถานะ    |
| ------------------------ | -------- |
| EasyDonate Webhook       | Core     |
| Donation Classification  | Core     |
| SHA-1 Identity Hash      | Core     |
| Order Management         | Core     |
| Transaction Management   | Core     |
| Partial Payment          | Core     |
| Transaction History      | Core     |
| External API             | Core     |
| Donation Alert           | Optional |
| ส่งไอเทมเข้าเกม          | ไม่ทำ    |
| ส่งสินค้าให้ผู้ซื้อ      | ไม่ทำ    |
| Inventory / Game Economy | ไม่ทำ    |

# **2. ระบบรับเงินและ EasyDonate**

## **2.1 การทำงาน**

**Player**

กรอกข้อมูลและโอนเงิน

**TrueMoney**

รับเงินเข้าบัญชีเจ้าของระบบโดยตรง

**EasyDonate**

ตรวจจับรายการเงินเข้า

**EasyBridge Webhook**

รับข้อมูลธุรกรรมอัตโนมัติ

EasyDonate ทำหน้าที่ตรวจจับเงินเข้าและแจ้งระบบของเราเท่านั้น

เราไม่ได้ใช้ EasyShop, EasyDonate Checkout หรือ Widget เป็นส่วนสำคัญของระบบ

## **2.2 Donation URL**

จาก URL ตัวอย่างที่มึงให้:

```
https://easydonate.app/PWTChannel?name=test&amount=20&message=Hello%20World!
```

เราจะนำ Parameters มาใช้ดังนี้:

| Parameter | หน้าที่         |
| --------- | --------------- |
| `name`    | Identity Hash   |
| `amount`  | จำนวนเงินที่โอน |
| `message` | Order ID        |

ตัวอย่าง URL สำหรับรายการเติมเงิน:

```
https://easydonate.app/PWTChannel?name=27a23c5cc27dff57037fd12a82314d00c3e3dda3&amount=20&message=123456789012345
```

เมื่อผู้เล่นเปิด URL นี้ ก็จะมีข้อมูลสำหรับการเติมเงินเตรียมไว้ตาม Parameters

**หมายเหตุ:** ต้องทดสอบว่า EasyDonate ส่งค่าที่มาจาก URL ทั้งสามตัวไปยัง Webhook จริงในรูปแบบใด และค่า `name` จะถูกส่งไปในข้อมูลผู้บริจาคตามที่เราคาดหวังหรือไม่

# **3. Identity Hash System**

Core Module

ส่วนนี้เป็นระบบระบุตัวตนของผู้เล่นหรือผู้ใช้บริการ

เราไม่กำหนดว่า Identity จะต้องเป็น Minecraft Username เพราะ EasyBridge ตั้งใจทำให้ Developer จากแพลตฟอร์มอื่นนำไปใช้ได้ด้วย

## **3.1 เปลี่ยนเป็น SHA-1**

เราตกลงเปลี่ยนจาก SHA-256 เป็น SHA-1

ตัวอย่าง:

```
27a23c5cc27dff57037fd12a82314d00c3e3dda3
```

ความยาวของ SHA-1 เมื่อแสดงเป็น Hex คือ 40 ตัวอักษร

| Algorithm | Hex Length |
| --------- | ---------- |
| SHA-1     | 40         |
| SHA-256   | 64         |

## **3.2 รองรับ Identity หลายรูปแบบ**

| Platform          | Identity ที่เลือกใช้ได้ |
| ----------------- | ----------------------- |
| Minecraft Java    | Username / UUID         |
| Minecraft Bedrock | Gamertag / XUID         |
| Roblox            | Username / User ID      |
| FiveM             | Player Identifier       |
| เกมอื่น           | User ID                 |
| เว็บไซต์          | Username / Account ID   |

Developer เป็นผู้กำหนดว่าอะไรจะถูกนำไป Hash

## **3.3 Configurable Hashing**

ค่าที่ควรปรับได้:

```
HASH_ALGORITHM=sha1
IDENTITY_NORMALIZATION=lowercase
HASH_ENCODING=hex
```

ตัวอย่างกระบวนการ:

```
Original Identity
       |
       v
Normalization
       |
       v
SHA-1
       |
       v
40-character Hex
       |
       v
EasyDonate name parameter
```

ตัวอย่างเช่น หาก Developer กำหนด Identity เป็น `Player123` และเลือก lowercase ก่อน Hash ระบบจะ Hash ข้อมูล `player123`

ต้องใช้กฎเดียวกันทั้งตอนสร้าง URL และตอนตรวจสอบรายการ

**ข้อควรระวัง:** SHA-1 ไม่ใช่ Encryption และมีข้อจำกัดด้าน Collision Resistance จึงใช้เป็น Identifier สำหรับจับคู่ข้อมูลเท่านั้น ห้ามใช้เป็นหลักฐานยืนยันการชำระเงินหรือ Authentication และชื่อผู้เล่นที่เดาได้อาจถูกนำมาคำนวณ Hash ย้อนเพื่อหาชื่อได้

# **4. Donate Message และ Transaction Filter**

Core Module

ระบบนี้เป็นตัวแยก Donation สองประเภท

1. Support Donation
2. Top-up Donation

เราไม่ต้องให้ผู้เล่นกรอกข้อมูลหลายช่องใน Message เพราะเราใช้ `name` สำหรับ Identity Hash และ `message` สำหรับ Order ID แล้ว

## **4.1 รูปแบบข้อมูล**

**Top-up Donation**

name

SHA-1

`27a23c5cc27dff57037fd12a82314d00c3e3dda3`

amount

**20 THB**

message

**123456789012345**

## **4.2 Logic การจำแนก**

```
Incoming Webhook
       |
       v
  Parse Parameters
       |
       v
  Validate Format
       |
       v
  Transaction Filter
       |
       +--------------------+
       |                    |
       v                    v
   Top-up Candidate     Support Donation
       |                    |
       v                    v
   Order Manager         Alert Module
       |
       v
   Order Validation
       |
       v
   Transaction History
```

เงื่อนไขการจำแนก:

| `message`      | `name`              | ผลลัพธ์                     |
| -------------- | ------------------- | --------------------------- |
| มี Order ID    | SHA-1 รูปแบบถูกต้อง | Top-up Candidate            |
| ไม่มี Order ID | ชื่อทั่วไป          | Support                     |
| มี Order ID    | ชื่อทั่วไป          | Invalid / Support ตามนโยบาย |
| ไม่มี Order ID | มี Hash             | Invalid / Support ตามนโยบาย |

การตรวจ Format เป็นเพียงการจำแนกขั้นต้น ไม่ได้แปลว่า Order ถูกต้อง

## **4.3 หน้าที่ของ Filter**

- ตรวจสอบว่า `name` เป็น Hex 40 ตัวอักษรหรือไม่
- ตรวจสอบรูปแบบ Order ID
- ตรวจสอบว่า Amount เป็นค่าที่ถูกต้อง
- ส่งรายการที่เข้าเงื่อนไขไป Order Manager
- ส่งรายการที่ไม่เข้าเงื่อนไขไป Alert หากเปิดใช้งาน

รายการทุกประเภทควรถูกบันทึกใน Transaction History เพื่อให้ตรวจสอบย้อนหลังได้

# **5. Order Management**

Core Module

นี่คือหนึ่งในฟีเจอร์หลักของ EasyBridge

เราไม่ต้องการให้ Developer เขียนระบบจัดการ Order เองทั้งหมด EasyBridge จะเป็นผู้จัดการ Order ID และสถานะการชำระเงินให้

## **5.1 Order ID**

Order ID เป็นหมายเลขอ้างอิงของคำสั่งซื้อ

ตัวอย่าง:

```
123456789012345
```

หน้าที่:

- ระบุคำสั่งซื้อ
- ใช้ค้นหา Order ในฐานข้อมูล
- เชื่อม Donation กับ Order
- ใช้ตรวจสอบสถานะการชำระเงิน
- ใช้ค้นหาประวัติธุรกรรม

Order ID ต้องไม่ซ้ำกันในระบบ และควรสุ่มหรือสร้างด้วยวิธีที่คาดเดายาก

## **5.2 การสร้าง Order**

Developer สามารถสร้าง Order ผ่าน API ของ EasyBridge

ตัวอย่าง Request ที่เสนอ:

```
POST /api/v1/orders
Content-Type: application/json
```

```
{
  "identity": "Player123",
  "product": "Legendary Bow Skin",
  "amount": 100,
  "currency": "THB"
}
```

EasyBridge จะดำเนินการ:

1. รับข้อมูลคำสั่งซื้อ
2. สร้าง Order ID
3. Normalize Identity ตาม Config
4. คำนวณ SHA-1
5. บันทึกข้อมูล Order
6. ส่ง Order ID และ Identity Hash กลับไปให้ Developer

ตัวอย่าง Response:

```
{
  "order_id": "123456789012345",
  "identity_hash": "27a23c5cc27dff57037fd12a82314d00c3e3dda3",
  "total_amount": 100,
  "currency": "THB",
  "status": "PENDING"
}
```

ข้อมูลนี้นำไปสร้าง Donation URL ได้ทันที

หมายเหตุ: API และ JSON ด้านบนเป็นรูปแบบที่เราเสนอ ยังไม่ใช่ API ที่มีอยู่แล้ว

## **5.3 Order Validation**

เมื่อได้รับ Webhook ที่ผ่าน Filter แล้ว Order Manager จะตรวจสอบ:

- Order ID มีอยู่จริงหรือไม่
- Order ยังเปิดรับการชำระเงินหรือไม่
- Identity Hash ตรงกับ Order หรือไม่
- Amount ถูกต้องหรือไม่
- Order ถูกชำระครบแล้วหรือยัง
- Transaction นี้เคยถูกประมวลผลแล้วหรือไม่

หากข้อมูลไม่ตรงกัน จะไม่เพิ่มยอดเงินให้ Order

## **5.4 Order Status**

สถานะที่เสนอ:

| Status           | ความหมาย            |
| ---------------- | ------------------- |
| `PENDING`        | ยังไม่มีเงินเข้า    |
| `PARTIALLY_PAID` | จ่ายเงินแล้วบางส่วน |
| `PAID`           | ชำระครบตามราคา      |
| `OVERPAID`       | ชำระเกินราคา        |
| `EXPIRED`        | Order หมดอายุ       |
| `CANCELLED`      | Order ถูกยกเลิก     |
| `INVALID`        | Order ไม่ถูกต้อง    |

เพิ่มเติม: `IDENTITY_MISMATCH` และ `AMOUNT_MISMATCH` ควรเป็นผลการตรวจสอบหรือ Error Code แยกต่างหาก ไม่จำเป็นต้องเป็นสถานะถาวรของ Order

# **6. Transaction Management**

Core Module

เราตกลงเพิ่ม Transaction ID เพื่อให้ระบบรู้ว่าแต่ละรายการโอนเป็นคนละธุรกรรม แม้ว่าจะใช้ Order ID เดียวกัน

## **6.1 ความแตกต่างระหว่าง ID**

| ID             | หน้าที่                  |
| -------------- | ------------------------ |
| Order ID       | ระบุคำสั่งซื้อ           |
| Transaction ID | ระบุการโอนเงินแต่ละครั้ง |

ตัวอย่าง:

```
Order ID: 123456789012345

Transaction ID: TX-001
Transaction ID: TX-002
Transaction ID: TX-003
```

ทั้งสาม Transaction สามารถเป็นส่วนหนึ่งของ Order เดียวกันได้

## **6.2 Transaction ID มาจากไหน?**

ลำดับความสำคัญที่ควรใช้:

1. ใช้ Transaction ID ที่ EasyDonate ส่งมา หากมีและมีความเป็นเอกลักษณ์
2. หากไม่มี ต้องหาวิธีสร้าง Event Identity ที่สามารถตรวจจับ Webhook Retry ได้
3. ไม่ควรสุ่ม Transaction ID ใหม่ทุกครั้งที่รับ Webhook เพราะจะป้องกันรายการซ้ำไม่ได้

ถ้า EasyDonate ไม่มี Transaction ID หรือ Event ID ที่เชื่อถือได้ เราต้องออกแบบวิธี Deduplication เพิ่มเติม และต้องยอมรับว่าการตรวจจับรายการซ้ำอาจไม่สมบูรณ์

## **6.3 Transaction Record**

ตัวอย่างข้อมูล:

```
{
  "transaction_id": "TX-001",
  "order_id": "123456789012345",
  "amount": 40,
  "currency": "THB",
  "status": "CONFIRMED",
  "received_at": "2026-12-06T20:00:00+07:00"
}
```

ทุก Transaction ต้องเก็บแยกกัน ไม่ควรเก็บเพียงยอดเงินสะสมใน Order

## **6.4 Duplicate Protection**

ระบบต้องป้องกัน:

- Webhook เดิมถูกส่งซ้ำ
- Transaction เดิมถูกนำมาประมวลผลอีกครั้ง
- Order เดิมถูกเติมยอดซ้ำจาก Event เดิม
- การประมวลผลพร้อมกันหลาย Request

ควรใช้ Unique Constraint กับ Transaction ID และทำการบันทึก Transaction พร้อมอัปเดต Order ใน Database Transaction เดียวกัน

# **7. Partial Payment**

Core Module

เราได้ตกลงให้รองรับการโอนเงินหลายครั้งใน Order เดียว

หากผู้เล่นโอนเงินไม่ครบ ไม่จำเป็นต้องสร้าง Order ใหม่

## **7.1 ตัวอย่างการทำงาน**

สมมุติ Order ราคา 100 บาท

**Order #123456789012345**

# **฿70**

จาก ฿100

PARTIALLY_PAID

| Transaction ID | Amount  |
| -------------- | ------- |
| TX-001         | ฿40     |
| TX-002         | ฿30     |
| **Total**      | **฿70** |

**Remaining**

# **฿30**

เมื่อผู้เล่นโอนเพิ่ม 30 บาทโดยใช้ Order ID เดิม:

```
TX-001 = 40 THB
TX-002 = 30 THB
TX-003 = 30 THB
----------------
Total   = 100 THB
```

Order จะเปลี่ยนสถานะเป็น `PAID`

## **7.2 สูตรคำนวณ**

\\[ TotalPaid = \sum ConfirmedTransactions \\]

\\[ Remaining = \max(0, OrderTotal - TotalPaid) \\]

ระบบต้องคำนวณจาก Transaction ที่ผ่านการตรวจสอบแล้วเท่านั้น

## **7.3 กรณีโอนเกิน**

สมมุติ Order ราคา 100 บาท แต่ยอดสะสมเป็น 120 บาท

```
Order Total = 100
Total Paid  = 120
Overpaid    = 20
```

สถานะเป็น `OVERPAID`

ต้องเก็บยอดเงินจริงทั้งหมดไว้ และเปิดให้ Developer กำหนดนโยบายจัดการยอดส่วนเกิน เช่น คืนเงินหรือเก็บเป็นเครดิต

ห้ามตัดยอดส่วนเกินทิ้งจากประวัติ

## **7.4 กรณี Order ไม่ถูกต้อง**

หากไม่พบ Order ID:

- ไม่เพิ่มยอดให้ Order ใด ๆ
- บันทึก Transaction เป็นรายการที่ตรวจสอบไม่ผ่าน
- เก็บข้อมูลไว้ให้ Admin ตรวจสอบ
- ไม่ส่งไปเติมสินค้าอัตโนมัติ

# **8. Transaction History**

Core Module

ระบบประวัติเป็นสิ่งที่เราต้องมี เพื่อให้ Admin สามารถตรวจสอบว่าเงินที่เข้ามาเป็นของใคร และเกี่ยวข้องกับ Order ไหน

## **8.1 ข้อมูลที่ต้องเก็บ**

| Field            | รายละเอียด              |
| ---------------- | ----------------------- |
| `transaction_id` | ID ของธุรกรรม           |
| `order_id`       | Order ที่เกี่ยวข้อง     |
| `identity_hash`  | Hash ของผู้เล่น         |
| `amount`         | จำนวนเงิน               |
| `currency`       | สกุลเงิน                |
| `type`           | Support / Top-up        |
| `status`         | สถานะธุรกรรม            |
| `received_at`    | เวลาที่ได้รับ Webhook   |
| `processed_at`   | เวลาที่ประมวลผล         |
| `error_code`     | สาเหตุที่ตรวจสอบไม่ผ่าน |

นอกจากนี้ควรเก็บ Event ID ต้นทาง, Payload ที่จำเป็น และข้อมูลอ้างอิงสำหรับตรวจสอบ โดยต้องปกป้องข้อมูลส่วนบุคคลและ Secret

## **8.2 ตัวอย่างประวัติ**

| Transaction | Order   | Amount | Result  |
| ----------- | ------- | ------ | ------- |
| TX-001      | ORD-123 | ฿40    | Partial |
| TX-002      | ORD-123 | ฿30    | Partial |
| TX-003      | ORD-123 | ฿30    | Paid    |
| TX-004      | ไม่มี   | ฿20    | Support |

## **8.3 Admin Dashboard**

หน้า Dashboard ควรมี:

- จำนวนเงินที่ได้รับ
- จำนวน Donation
- จำนวน Top-up
- จำนวน Order ที่รอชำระ
- จำนวน Order ที่ชำระบางส่วน
- จำนวน Order ที่ชำระครบ
- รายการที่ผิดปกติ
- ประวัติธุรกรรมล่าสุด

Admin สามารถค้นหาด้วย:

- Order ID
- Transaction ID
- Identity Hash
- สถานะ
- ช่วงวันที่

**ข้อสำคัญ:** เนื่องจาก SHA-1 ไม่สามารถถอดกลับเป็น Username ได้ Dashboard จะไม่สามารถรู้ชื่อผู้เล่นจาก Hash เพียงอย่างเดียว เราจึงควรเก็บ Identity ต้นฉบับไว้ใน Order ตอนสร้างด้วย และจำกัดสิทธิ์การเข้าถึงข้อมูลดังกล่าว

# **9. Alert Module**

Optional Module

Alert เป็น Module เสริมที่ติดตั้งหรือถอนออกได้ โดยไม่กระทบ Core

หน้าที่ของ Alert คือแสดงรายการ Support Donation ที่ไม่ตรงกับเงื่อนไข Top-up

## **9.1 Flow**

```
Webhook
   |
   v
Parser
   |
   v
Filter
   |
   +---- Match ----> Order Manager
   |                     |
   |                     v
   |                 History
   |
   +---- No Match ----> Alert
                            |
                            v
                         History
```

หลักการคือ:

- ถ้าตรงกับเงื่อนไข Top-up จะส่งให้ Order Manager
- ถ้าไม่ตรง จะส่งเข้า Alert
- หากปิด Alert จะไม่ต้องแสดงการแจ้งเตือน แต่ยังบันทึกประวัติ Donation ได้

## **9.2 ฟีเจอร์ Alert**

- OBS Browser Source
- Custom Alert Template
- Sound Effects
- Animation
- Donator Name
- Donation Amount
- Donation Message
- การตั้งค่าระยะเวลาแสดงผล

## **9.3 ติดตั้งและถอน Alert**

เราได้คุยกันว่าจะมี Script แยกสำหรับ Windows และ Linux

```
scripts/
├── install-alert.bat
├── install-alert.sh
├── remove-alert.bat
└── remove-alert.sh
```

### `remove-alert.bat`

สำหรับ Windows

### `remove-alert.sh`

สำหรับ Linux

หน้าที่ของทั้งคู่:

1. ตรวจสอบว่า Alert ติดตั้งอยู่หรือไม่
2. ปิดการทำงานของ Alert
3. หยุด Process ที่เกี่ยวข้อง
4. ลบเฉพาะไฟล์ของ Alert
5. เก็บ Config หลัก
6. เก็บ Order และ Transaction History
7. ไม่กระทบ Core

ควรมี `--dry-run` เพื่อแสดงรายการที่จะลบก่อนลงมือจริง

นอกจากนี้ควรมี `install-alert` สำหรับติดตั้งกลับด้วย

# **10. External API**

Core Module

EasyBridge ควรเปิด API ให้ Developer เชื่อมต่อระบบของตัวเองได้

เราไม่ได้ทำระบบส่งของ แต่ให้ข้อมูลที่ระบบส่งของต้องใช้

## **10.1 API ที่ควรมี**

| Method | Endpoint                          | หน้าที่            |
| ------ | --------------------------------- | ------------------ |
| `POST` | `/api/v1/orders`                  | สร้าง Order        |
| `GET`  | `/api/v1/orders/:id`              | ดู Order           |
| `GET`  | `/api/v1/orders/:id/transactions` | ดูธุรกรรมของ Order |
| `GET`  | `/api/v1/transactions/:id`        | ดู Transaction     |
| `GET`  | `/api/v1/transactions`            | ดูประวัติ          |
| `GET`  | `/api/v1/health`                  | ตรวจสอบระบบ        |

Endpoint เหล่านี้เป็นข้อเสนอสำหรับการออกแบบ ไม่ใช่ Endpoint ที่ EasyDonate มีให้

## **10.2 ตัวอย่างการเรียกดู Order**

```
GET /api/v1/orders/123456789012345
```

ตัวอย่าง Response:

```
{
  "order_id": "123456789012345",
  "identity_hash": "27a23c5cc27dff57037fd12a82314d00c3e3dda3",
  "total_amount": 100,
  "paid_amount": 70,
  "remaining_amount": 30,
  "currency": "THB",
  "status": "PARTIALLY_PAID"
}
```

Developer สามารถนำข้อมูลนี้ไปตรวจสอบในระบบของตัวเองได้

## **10.3 API Authentication**

เนื่องจาก API สามารถอ่านข้อมูล Order และ Identity ได้ จึงควรมี API Authentication แยกต่างหาก เช่น API Token สำหรับระบบภายนอก

ไม่ควรใช้ EasyDonate API Key ร่วมกับ API ของ EasyBridge

# **11. Webhook Security**

ต้องให้ความสำคัญเป็นพิเศษ

เราเคยคุยกันเรื่องคนยิง Webhook ปลอม ซึ่งเป็นความเสี่ยงที่ต้องจัดการตั้งแต่แรก

## **11.1 ปัญหาที่ต้องป้องกัน**

- ผู้ไม่หวังดีส่ง Webhook ปลอม
- ปลอม Order ID
- ปลอม Identity Hash
- ปลอม Amount
- ส่ง Webhook เดิมซ้ำ
- ส่ง Request จำนวนมากเพื่อรบกวนระบบ
- พยายามทำให้ Order ถูกนับเงินซ้ำ

## **11.2 แนวทางป้องกัน**

| วิธี                      | หน้าที่                                    |
| ------------------------- | ------------------------------------------ |
| HTTPS                     | เข้ารหัสการรับส่งข้อมูล                    |
| Webhook Signature         | ตรวจสอบลายเซ็นผู้ส่ง หาก EasyDonate รองรับ |
| Secret Token              | ใช้เป็นชั้นป้องกันเพิ่มเติม หากตั้งค่าได้  |
| Transaction Deduplication | ป้องกันรายการซ้ำ                           |
| Order Validation          | ตรวจ Order ID                              |
| Identity Validation       | ตรวจ Hash กับ Order                        |
| Amount Validation         | ตรวจจำนวนเงิน                              |
| Rate Limiting             | จำกัด Request                              |
| Database Transaction      | ป้องกันข้อมูลชนกัน                         |

เราเลือกใช้ Webhook เป็นหลัก ไม่ต้องนำ EasyDonate API Key มาใส่ใน URL หรือส่งให้ Client

**ข้อจำกัดที่ต้องยืนยัน:** ยังไม่มีข้อมูลยืนยันว่า Custom Webhook ของ EasyDonate รองรับ HMAC Signature หรือ Authentication Header หรือไม่

หากไม่มี ระบบต้องไม่อ้างว่าตรวจสอบผู้ส่งได้อย่างสมบูรณ์

Secret ใน URL ช่วยป้องกันคนที่ไม่รู้ Secret แต่ไม่ได้พิสูจน์ว่า Request มาจาก EasyDonate จริง หากมีคนได้ URL ไปก็สามารถเลียนแบบ Request ได้

ดังนั้นก่อนเปิดใช้งานจริง ต้องมีวิธีตรวจสอบความน่าเชื่อถือของธุรกรรมที่เพียงพอ หากทำไม่ได้ ให้พักรายการไว้ตรวจสอบแทนการเพิ่มยอดอัตโนมัติ

# **12. Repository Structure**

ทั้งหมดอยู่ใน Repository เดียวตามที่เราตกลงกัน

ไม่แยก EasyBridge-Alert และไม่สร้าง Top-up Repository

**EasyBridge**

Main Repository

```

EasyBridge/
│
├── core/
│   ├── webhook/
│   │   ├── receiver
│   │   ├── validator
│   │   └── handler
│   │
│   ├── parser/
│   │   ├── payload
│   │   └── message
│   │
│   ├── filter/
│   │   └── classifier
│   │
│   ├── hashing/
│   │   ├── sha1
│   │   └── sha256
│   │
│   └── security/
│       ├── authentication
│       ├── rate-limit
│       └── deduplication
│
├── orders/
│   ├── manager/
│   ├── validation/
│   └── status/
│
├── transactions/
│   ├── manager/
│   ├── history/
│   └── partial-payment/
│
├── modules/
│   └── alert/
│       ├── templates/
│       ├── sounds/
│       ├── browser-source/
│       └── config/
│
├── api/
│   ├── routes/
│   ├── middleware/
│   └── controllers/
│
├── dashboard/
│
├── database/
│   ├── migrations/
│   └── schemas/
│
├── scripts/
│   ├── install-alert.bat
│   ├── install-alert.sh
│   ├── remove-alert.bat
│   └── remove-alert.sh
│
├── config/
├── docs/
├── tests/
│
├── .env.example
├── docker-compose.yml
├── README.md
├── LICENSE
└── .gitignore
  
```

หมายเหตุ: นี่เป็นโครงสร้างเป้าหมาย ไม่จำเป็นต้องสร้างทุกไฟล์ตั้งแต่วันแรก

## **หลักการแยกส่วน**

- `core/` ทำงานได้โดยไม่ต้องติดตั้ง Alert
- `orders/` จัดการ Order
- `transactions/` จัดการรายการโอน
- `modules/alert/` เป็น Optional
- `api/` เปิดให้ระบบภายนอกเชื่อมต่อ
- `dashboard/` เป็นส่วนแสดงผลและจัดการข้อมูล

# **13. Configuration**

Developer ควรตั้งค่าระบบผ่าน Environment Variables และไฟล์ Config โดยไม่ต้องแก้ Source Code หลัก

ตัวอย่าง `.env.example`:

```
# EasyBridge
PORT=3000
NODE_ENV=production

# EasyDonate
EASYDONATE_WEBHOOK_ENABLED=true

# Identity
HASH_ALGORITHM=sha1
IDENTITY_NORMALIZATION=lowercase
HASH_ENCODING=hex

# Message
MESSAGE_SEPARATOR=-

# Alert
ENABLE_ALERT=false

# Database
DATABASE_URL=

# Security
WEBHOOK_SECRET=
API_TOKEN=
```

ตัวอย่างนี้เป็น Config เริ่มต้นที่เสนอ ยังต้องปรับตาม Framework และวิธี Authentication ที่เลือกจริง

### **ตัวเลือก Hash**

| Config   | ผลลัพธ์           |
| -------- | ----------------- |
| `sha1`   | 40 Hex Characters |
| `sha256` | 64 Hex Characters |

ค่าเริ่มต้นของโปรเจกต์คือ `sha1` ตามที่เราตกลงกัน

# **14. Database Design**

กูเสนอให้แยกข้อมูลเป็นตาราง เพื่อไม่ให้ Order กับ Transaction ปะปนกัน

## **14.1 Orders**

| Field               | หน้าที่                    |
| ------------------- | -------------------------- |
| `id`                | Primary Key                |
| `order_id`          | Public Order ID            |
| `identity_hash`     | SHA-1 หรือ Hash ตาม Config |
| `identity_value`    | Identity ต้นฉบับ           |
| `product_reference` | ข้อมูลสินค้าอ้างอิง        |
| `total_amount`      | ราคาที่ต้องชำระ            |
| `currency`          | สกุลเงิน                   |
| `status`            | สถานะ Order                |
| `created_at`        | เวลาสร้าง                  |
| `expires_at`        | เวลาหมดอายุ                |

## **14.2 Transactions**

| Field             | หน้าที่               |
| ----------------- | --------------------- |
| `id`              | Primary Key           |
| `transaction_id`  | Transaction ID        |
| `order_id`        | Order ที่เกี่ยวข้อง   |
| `amount`          | ยอดเงิน               |
| `currency`        | สกุลเงิน              |
| `status`          | สถานะธุรกรรม          |
| `source_event_id` | ID จาก Webhook ต้นทาง |
| `received_at`     | เวลารับ               |
| `processed_at`    | เวลาประมวลผล          |

## **14.3 Webhook Events**

ตารางนี้ช่วยให้ตรวจสอบ Webhook ที่เข้ามาได้ แม้รายการจะไม่ใช่ Top-up

| Field               | หน้าที่                    |
| ------------------- | -------------------------- |
| `event_id`          | Internal Event ID          |
| `source_event_id`   | ID จากผู้ให้บริการ         |
| `payload_reference` | ข้อมูล Payload             |
| `classification`    | Support / Top-up Candidate |
| `processing_status` | ผลการประมวลผล              |
| `received_at`       | เวลารับ                    |

ควรมี Unique Constraint กับ Source Event ID เมื่อมี ID ที่เชื่อถือได้ และกำหนดนโยบายเก็บรักษา Payload อย่างปลอดภัย

## **14.4 ความสัมพันธ์ของข้อมูล**

```
          Orders
            |
            | 1:N
            |
       Transactions

          Webhook Events
            |
            | 0:1 หรือ 1:1
            |
       Transactions
```

หนึ่ง Order สามารถมีหลาย Transaction ได้ แต่ Transaction หนึ่งรายการต้องไม่ถูกนับเข้ากับหลาย Order

# **15. Development Roadmap**

กูเสนอให้แบ่งการพัฒนาเป็น Phase เพื่อให้ทดสอบได้ทีละส่วน

1. **Phase 1: Core Foundation**
   - ตั้ง Repository
   - เลือกภาษาและ Framework
   - สร้าง Webhook Receiver
   - ทำ Payload Parser
   - ทำ Logging
2. **Phase 2: Identity & Filter**
   - SHA-1
   - SHA-256
   - Identity Normalization
   - Message Parser
   - Donation Classification
3. **Phase 3: Order Management**
   - สร้าง Order
   - สร้าง Order ID
   - ตรวจ Order
   - ตรวจ Identity
   - จัดการ Order Status
4. **Phase 4: Transaction Management**
   - Transaction ID
   - Duplicate Protection
   - Partial Payment
   - Overpayment
   - Transaction History
5. **Phase 5: API**
   - Order API
   - Transaction API
   - History API
   - Authentication
6. **Phase 6: Alert Module**
   - Browser Source
   - Alert Template
   - Sound
   - install-alert
   - remove-alert
7. **Phase 7: Dashboard**
   - Admin Dashboard
   - Order History
   - Transaction History
   - Search & Filter
   - Error Monitoring
8. **Phase 8: Testing & Release**
   - Unit Tests
   - Integration Tests
   - Webhook Security Tests
   - Docker
   - Documentation
   - GitHub Release

# **16. สิ่งที่ต้องทดสอบกับ EasyDonate ก่อน**

มีรายละเอียดจากฝั่ง EasyDonate ที่ยังต้องพิสูจน์ด้วยการทดลองจริง ไม่ควรเขียนระบบโดยสมมติไปก่อน

| รายการ           | สิ่งที่ต้องตรวจสอบ                                |
| ---------------- | ------------------------------------------------- |
| `name`           | URL Parameter ถูกส่งเข้า Webhook หรือไม่          |
| `amount`         | Webhook ส่งยอดเงินจริงในรูปแบบใด                  |
| `message`        | ส่ง Order ID กลับมาตรง ๆ หรือไม่                  |
| Transaction ID   | มี ID เฉพาะของแต่ละรายการหรือไม่                  |
| Signature        | รองรับ HMAC หรือไม่                               |
| Authentication   | รองรับ Custom Header หรือ Secret หรือไม่          |
| Retry            | Webhook ถูกส่งซ้ำเมื่อปลายทางไม่ตอบหรือไม่        |
| Event Ordering   | มีโอกาสที่ Webhook จะมาถึงไม่เรียงลำดับหรือไม่    |
| Amount Precision | รองรับทศนิยมกี่ตำแหน่ง                            |
| TrueMoney        | รายการเงินเข้าทุกประเภทถูกส่งเข้า Webhook หรือไม่ |

โดยเฉพาะ Transaction ID และ Webhook Authentication เป็นสองเรื่องที่ต้องตรวจให้ชัดก่อนเปิดรับเงินจริงอัตโนมัติ

# **17. หลักการสำคัญของโปรเจกต์**

นี่คือข้อกำหนดที่กูอยากให้ยึดไว้ตลอดการพัฒนา

1. EasyDonate เป็นผู้ตรวจจับรายการเงินเข้า
2. EasyBridge เป็นผู้รับ Webhook และจัดการข้อมูล
3. `name` ใช้เก็บ Identity Hash
4. `amount` ใช้ระบุยอดเงิน
5. `message` ใช้เก็บ Order ID
6. SHA-1 เป็น Hash Algorithm เริ่มต้น
7. Developer สามารถเปลี่ยน Algorithm ได้
8. Order ID เป็นตัวอ้างอิงคำสั่งซื้อหลัก
9. Transaction ID แยกแต่ละรายการโอน
10. รองรับ Partial Payment
11. ป้องกัน Transaction ซ้ำ
12. เก็บ Transaction History ทุกประเภท
13. Alert เป็น Optional Module
14. มี `remove-alert.bat` และ `remove-alert.sh`
15. ถอน Alert แล้ว Core และ Order Data ต้องไม่เสียหาย
16. ไม่มีระบบส่งสินค้าเข้าเกมใน EasyBridge
17. เปิด API ให้ Developer เชื่อมต่อระบบภายนอก
18. ไม่เชื่อ Webhook โดยไม่มีการตรวจสอบความน่าเชื่อถือ

# **18. รายละเอียดที่ยังไม่ได้ตัดสินใจ**

เพื่อไม่ให้กูเดาแทนมึง จะเก็บประเด็นเหล่านี้ไว้ก่อน

**รายการตัดสินใจภายหลัง**

0/8 ตัดสินใจแล้ว

**ภาษาโปรแกรมหลัก**

ยังไม่ได้เลือกภาษาและ Framework

**Database**

ยังไม่ได้เลือก SQLite, PostgreSQL หรือฐานข้อมูลอื่น

**Dashboard**

ยังไม่ได้กำหนดว่าจะใช้ Web Dashboard เต็มรูปแบบหรือ CLI ก่อน

**Webhook Authentication**

ต้องตรวจสอบความสามารถจริงของ EasyDonate

**Transaction ID Source**

ต้องตรวจสอบว่ามี ID จาก EasyDonate หรือไม่

**Order Expiration**

ยังไม่ได้กำหนดอายุ Order

**Overpayment Policy**

ยังไม่ได้กำหนดวิธีคืนเงินหรือเก็บเครดิต

**Alert Technology**

ยังไม่ได้เลือกเทคโนโลยี Browser Source และ Audio

# **19. ภาพรวมสุดท้ายของ EasyBridge**

นี่คือ Architecture ที่เราจะยึดเป็นหลัก

# **EasyBridge**

This project was created by a GitHub user named 'atom3379' (https://github.com/atom3379) and has no affiliation with EasyDonate.
โปรเจกต์นี้สร้างขึ้นโดยผู้ใช้งาน GitHub ที่ชื่อ 'atom3379' (https://github.com/atom3379) และไม่มีผลประโยชน์ใด ๆ ที่ร่วมกันกับ EasyDonate

**EasyDonate**

TrueMoney Detection

**Webhook Receiver**

รับและตรวจสอบข้อมูล

**Parser & Identity**

SHA-1 / SHA-256 / Order ID

**Transaction Filter**

Support / Top-up Candidate

**Support**

Optional Alert

แจ้งเตือน Donation

**Top-up**

Order Manager

ตรวจ Order และยอดเงิน

**Transaction Management**

Transaction ID / Partial Payment / Duplicate Protection

**Database & External API**

Order History / Transaction History / Developer Integration

## **สรุปเป้าหมาย**

**EasyBridge จะเป็นระบบกลางที่ทำให้ Developer ไม่ต้องเขียนระบบตรวจจับเงินเข้าและจัดการ Order เองตั้งแต่ต้น**

Developer มีหน้าที่สร้าง Order ผ่าน API และนำสถานะการชำระเงินจาก EasyBridge ไปเชื่อมกับระบบของตัวเอง ส่วน EasyBridge รับผิดชอบ Webhook, Identity, Order, Transaction, Partial Payment และประวัติทั้งหมด

Alert เป็นเพียง Module เสริมที่ติดตั้งหรือถอนได้ตามต้องการ

**ชื่อโปรเจกต์:** EasyBridge\
**Tagline:** This project was created by a GitHub user named 'atom3379' (https://github.com/atom3379) and has no affiliation with EasyDonate.\
**Tagline (TH):** โปรเจกต์นี้สร้างขึ้นโดยผู้ใช้งาน GitHub ที่ชื่อ 'atom3379' (https://github.com/atom3379) และไม่มีผลประโยชน์ใด ๆ ที่ร่วมกันกับ EasyDonate\
**รูปแบบ:** Open Source, Single Repository, Modular Architecture

นี่คือแผนหลักฉบับรวมของเรา โดยแยกสิ่งที่ตกลงแล้วออกจากสิ่งที่ยังต้องทดสอบ ไม่ถือว่ารายละเอียด API ที่เราร่างขึ้นเป็นความสามารถที่ EasyDonate ยืนยันแล้ว