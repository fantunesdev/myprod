from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('boards', '0006_shared_labels'),
    ]

    operations = [
        migrations.AddField(
            model_name='card',
            name='due_date_completed',
            field=models.BooleanField(default=False, verbose_name='prazo concluído'),
        ),
    ]
