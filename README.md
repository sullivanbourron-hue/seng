# Chantier Gagné

Application pour artisans du bâtiment :

1. **Appel manqué → SMS** : l'artisan renvoie ses appels non décrochés vers un numéro Twilio. L'application lit un message d'accueil, enregistre un éventuel message vocal, envoie un SMS au client (si c'est un portable) avec un lien vers un formulaire, puis prévient l'artisan.
2. **Relance des devis** : l'artisan saisit ses devis dans son espace. Relances automatiques à J+3, J+7 et J+15 avec un lien de réponse en un clic. Les relances s'arrêtent dès que le client répond.
3. **Avis Google** : à la fin d'un chantier, un SMS avec le lien d'avis, puis un rappel à J+3 si le lien n'a pas été ouvert.
4. **Bilan mensuel** envoyé à l'artisan le 1er de chaque mois (ou le premier jour ouvré).

Les SMS non urgents partent du lundi au samedi, de 9 h à 19 h 30, hors jours fériés.

## Pages

| Adresse | Pour qui |
| --- | --- |
| `/admin` | Toi (mot de passe `ADMIN_PASSWORD`) : créer les artisans, voir les SMS, tester |
| `/a/<jeton>` | L'artisan : demandes, devis, avis, chiffres du mois |
| `/d/<code>` | Le client après un appel manqué |
| `/r/<code>` | Le client qui répond à une relance de devis |
| `/avis/<code>` | Redirection vers la page d'avis Google |
| `/twilio/voice` | Webhook Twilio « A call comes in » |
| `/health` | Vérification que le service tourne |

## Lancer en local

```bash
npm install
ADMIN_PASSWORD=test npm start      # mode test : aucun SMS réel

```

Puis ouvrir http://localhost:3000/admin (identifiant : n'importe lequel, mot de passe : `test`).

## Mise en ligne

Suivre le guide « Mise en marche — Chantier Gagné ». Variables d'environnement : voir `.env.example`.
Hébergement prévu : Railway, avec un volume monté sur `/data`.
