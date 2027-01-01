# RDS certificate authorities

The public root certificates Amazon RDS signs database certificates with, one file per region.
Terraform passes the file for `var.region` to every task that connects to MySQL, as
`DATABASE_SSL_CA` for the application roles and `DB_SSL_CA` for the db-bootstrap task (OB-296).
There is no secret here.

`us-east-1-bundle.pem` holds the three current roots: `rds-ca-rsa2048-g1`, which
`modules/data/main.tf` pins the instance to, plus `rds-ca-rsa4096-g1` and `rds-ca-ecc384-g1`, so
changing that pin does not also need a new file. They were extracted from the `aws-ssl-profiles`
1.1.2 npm package (the copy `mysql2` itself ships), not downloaded from AWS. **Before the first
apply, compare them with the bundle AWS publishes:**

```bash
curl -s https://truststore.pki.rds.amazonaws.com/us-east-1/us-east-1-bundle.pem | awk '/BEGIN/{c="openssl x509 -noout -subject -fingerprint -sha256"} {print | c} /END/{close(c)}'
```

It should list these three SHA-256 fingerprints:

| Root       | SHA-256 fingerprint                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------- |
| RSA2048 G1 | `E4:CE:41:D0:69:F4:BD:CD:B7:14:25:90:58:96:1E:E4:2E:D1:8C:F2:BF:62:7A:3D:64:7A:FF:25:43:7D:4B:68` |
| RSA4096 G1 | `1C:75:3C:F0:33:4F:F8:2A:47:E0:D3:20:58:39:C8:54:9B:7D:9A:8A:3D:9A:68:5C:CC:EC:C8:0F:82:FE:97:E6` |
| ECC384 G1  | `82:D9:9E:9E:40:97:03:04:4C:3F:88:6F:87:A0:40:8C:96:CD:74:DE:E2:C9:BA:92:0E:65:53:A3:2E:37:25:39` |

**Another region** needs its own `<region>-bundle.pem` here. Without one, `plan` fails on the missing
file, which is intended: the alternative is a deployment whose every connection is refused.

**Rotation.** The RSA2048 root expires in 2061. If AWS introduces new roots, add them to the file and
deploy it _before_ changing `ca_cert_identifier`, so that clients trust the new CA before the server
presents it.
